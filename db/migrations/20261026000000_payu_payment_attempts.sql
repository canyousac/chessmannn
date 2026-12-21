-- ============================================================================
-- PayU payment attempts: per-attempt reference + locked amount, late-success
-- reconciliation, checkout claim, safe abandonment.  REVIEW ONLY - NOT APPLIED.
--
-- Invariants
--   * One registration_payments row per registration (unchanged).
--   * Every PayU checkout attempt gets its own row here, with a unique
--     merchant reference (txnid) and an amount locked once checkout starts.
--   * A verified success for ANY attempt of the payment marks the payment paid
--     exactly once; later successes are recorded as duplicate_capture for
--     refund review, never as a second confirmation.
--   * A failure/pending for a non-current attempt never touches the payment.
--   * Nothing here changes existing payment rows; additive only.
--   * Cashfree is untouched: it has no attempt rows and keeps the original
--     provider_order_id lookup path.
-- Rollback: see bottom of file.
-- ============================================================================

-- 1. Attempt ledger ----------------------------------------------------------
create table if not exists public.registration_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.registration_payments(id) on delete cascade,
  attempt integer not null check (attempt between 1 and 999),
  provider public.payment_provider not null,
  provider_order_id text not null check (char_length(provider_order_id) between 1 and 128),
  amount numeric(12,2) not null check (amount > 0),
  currency text not null,
  status text not null default 'initiated'
    check (status in ('initiated','pending','paid','failed','abandoned','superseded')),
  checkout_started_at timestamptz,          -- set once, by the checkout claim
  last_verified_at timestamptz,
  provider_payment_id text,
  failure_code text check (failure_code is null or failure_code ~ '^[a-z0-9_]{1,60}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (payment_id, attempt),
  unique (provider, provider_order_id)
);

create index if not exists registration_payment_attempts_open_idx
  on public.registration_payment_attempts(status, checkout_started_at)
  where status in ('initiated','pending');

-- Server-only table: no anon/authenticated access, no policies.
grant all on public.registration_payment_attempts to service_role;
alter table public.registration_payment_attempts enable row level security;

comment on table public.registration_payment_attempts is
  'One row per gateway checkout attempt. amount is locked once checkout_started_at is set. service_role only.';

-- Deterministic txnid, identical to src/lib/payment/payu/checkout.ts buildPayuTxnId.
create or replace function public.payu_txnid(_payment_id uuid, _attempt integer)
returns text language sql immutable
as $$ select 'CM' || left(replace(_payment_id::text, '-', ''), 20) || 'A' || _attempt::text $$;

-- Bounded, sanitized failure text. Gateway free text never stored raw.
create or replace function public.gateway_sanitize_reason(_text text)
returns text language sql immutable
as $$
  select nullif(left(btrim(regexp_replace(coalesce(_text, ''), '[^A-Za-z0-9 _.,:()-]', '', 'g')), 120), '')
$$;

-- 2. Intent: create attempt rows; lock amount once checkout started ----------
-- Same signature and return shape as before; adds 'attempt_id' and
-- 'checkout_started_at' to the result.
create or replace function public.gateway_prepare_payment_intent(
  _registration_token text,
  _provider public.payment_provider
)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  reg public.registrations;
  frm public.registration_forms;
  settings public.tournament_payment_settings;
  existing public.registration_payments;
  pay public.registration_payments;
  att public.registration_payment_attempts;
  tournament_name text;
  org_name text;
  next_attempt integer;
  action text;
begin
  if _registration_token is null or btrim(_registration_token) = '' then
    raise exception 'PAYMENT_REGISTRATION_NOT_FOUND';
  end if;

  select * into reg from public.registrations
   where public_token = _registration_token for update;
  if not found or reg.deleted_at is not null then
    raise exception 'PAYMENT_REGISTRATION_NOT_FOUND';
  end if;
  if reg.status not in ('pending', 'payment_pending', 'waitlisted') then
    raise exception 'PAYMENT_REGISTRATION_CLOSED';
  end if;

  settings := public.resolve_registration_payment_settings(reg);
  if settings.id is null or settings.entry_fee = 0 or settings.provider is null then
    raise exception 'PAYMENT_NOT_REQUIRED';
  end if;
  if settings.provider <> _provider then
    raise exception 'PAYMENT_PROVIDER_MISMATCH';
  end if;

  select name into tournament_name from public.tournaments where id = reg.tournament_id;
  select * into frm from public.registration_forms where id = reg.form_id;
  if tournament_name is null and frm.event_id is not null then
    select name into tournament_name from public.events where id = frm.event_id;
  end if;
  select name into org_name from public.organizations where id = reg.organization_id;

  select * into existing from public.registration_payments
   where registration_id = reg.id for update;

  if existing.id is not null then
    if existing.provider <> _provider then
      raise exception 'PAYMENT_PROVIDER_MISMATCH';
    end if;

    if existing.status = 'approved' then
      return jsonb_build_object(
        'action', 'already_paid', 'payment_id', existing.id,
        'payment_status', existing.status, 'registration_status', reg.status,
        'provider', existing.provider, 'provider_order_id', existing.provider_order_id,
        'amount', existing.amount, 'currency', existing.currency,
        'attempt', existing.attempt_count, 'tournament_name', tournament_name,
        'organization_name', org_name, 'reference', upper(substr(reg.public_token, 1, 8)));
    end if;

    if existing.status = 'rejected' then
      if existing.attempt_count >= 50 then
        raise exception 'PAYMENT_ATTEMPT_LIMIT';
      end if;
      next_attempt := existing.attempt_count + 1;
      -- Previous open attempts stay resolvable for late callbacks.
      update public.registration_payment_attempts
         set status = 'superseded', updated_at = now()
       where payment_id = existing.id and status in ('initiated','pending');
      update public.registration_payments
         set status = 'submitted', attempt_count = next_attempt,
             provider_order_id = null, provider_payment_id = null,
             provider_idempotency_key = null, provider_status = null,
             failure_reason = null, paid_at = null,
             amount = settings.entry_fee, currency = settings.currency,
             method = 'gateway', submitted_at = now(), updated_at = now()
       where id = existing.id
      returning * into pay;
      action := 'retry';
    else
      -- Reuse. Amount may only follow the fee while the attempt has never been
      -- sent to the gateway; once checkout started it is locked.
      select * into att from public.registration_payment_attempts
       where payment_id = existing.id and attempt = existing.attempt_count;
      if att.id is not null and att.checkout_started_at is not null then
        update public.registration_payments
           set method = 'gateway', updated_at = now()
         where id = existing.id returning * into pay;
        action := 'reused_locked';
      else
        update public.registration_payments
           set amount = settings.entry_fee, currency = settings.currency,
               method = 'gateway', updated_at = now()
         where id = existing.id returning * into pay;
        action := 'reused';
      end if;
    end if;
  else
    insert into public.registration_payments (
      registration_id, organization_id, tournament_id,
      provider, method, status, amount, currency, attempt_count
    ) values (
      reg.id, reg.organization_id, reg.tournament_id,
      _provider, 'gateway', 'submitted', settings.entry_fee, settings.currency, 1
    ) returning * into pay;
    action := 'created';
  end if;

  if _provider = 'payu' then
    insert into public.registration_payment_attempts (
      payment_id, attempt, provider, provider_order_id, amount, currency
    ) values (
      pay.id, pay.attempt_count, _provider,
      public.payu_txnid(pay.id, pay.attempt_count), pay.amount, pay.currency
    )
    on conflict (payment_id, attempt) do update
       set amount = case when registration_payment_attempts.checkout_started_at is null
                         then excluded.amount else registration_payment_attempts.amount end,
           currency = case when registration_payment_attempts.checkout_started_at is null
                           then excluded.currency else registration_payment_attempts.currency end,
           updated_at = now()
    returning * into att;
  end if;

  insert into public.registration_payment_events (
    payment_id, registration_id, organization_id, event_type,
    from_status, to_status, provider, processing_status, processed_at, payload
  ) values (
    pay.id, pay.registration_id, pay.organization_id, 'gateway_intent',
    coalesce(existing.status, pay.status), pay.status, _provider, 'processed', now(),
    jsonb_build_object('action', action, 'attempt', pay.attempt_count)
  );

  return jsonb_build_object(
    'action', action, 'payment_id', pay.id, 'payment_status', pay.status,
    'registration_status', reg.status, 'provider', pay.provider,
    'provider_order_id', pay.provider_order_id, 'amount', pay.amount,
    'currency', pay.currency, 'attempt', pay.attempt_count,
    'attempt_id', att.id, 'checkout_started_at', att.checkout_started_at,
    'tournament_name', tournament_name, 'organization_name', org_name,
    'reference', upper(substr(reg.public_token, 1, 8)));
end;
$$;

-- 3. Checkout claim: one gateway submission per attempt from ChessManager ----
-- Returns 'claimed' exactly once per attempt. Any later call returns
-- 'already_started' and the server must run a PayU status check instead of
-- issuing another form for the same txnid.
create or replace function public.gateway_claim_attempt_checkout(_attempt_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare att public.registration_payment_attempts;
begin
  update public.registration_payment_attempts
     set checkout_started_at = now(), updated_at = now()
   where id = _attempt_id and checkout_started_at is null and status = 'initiated'
  returning * into att;
  if found then
    return jsonb_build_object('result', 'claimed', 'amount', att.amount,
                              'currency', att.currency, 'txnid', att.provider_order_id);
  end if;
  select * into att from public.registration_payment_attempts where id = _attempt_id;
  if not found then
    return jsonb_build_object('result', 'unknown_attempt');
  end if;
  return jsonb_build_object('result', 'already_started', 'status', att.status,
                            'checkout_started_at', att.checkout_started_at,
                            'txnid', att.provider_order_id);
end;
$$;

-- 4. Close an unpaid attempt after a server-side PayU check -------------------
-- Only the CURRENT attempt of an unsettled payment. _evidence:
--   'verified_failed' - PayU verify_payment says failure.
--   'not_found'       - PayU has no record AND checkout started >= 20 min ago
--                       (PayU's hosted page has expired by then).
-- Anything else (timeout, unavailable, pending) is refused: stays pending.
-- The attempt row survives, so a later verified success is still reconciled.
create or replace function public.gateway_close_unpaid_attempt(
  _attempt_id uuid, _evidence text
)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  att public.registration_payment_attempts;
  pay public.registration_payments;
begin
  if _evidence not in ('verified_failed', 'not_found') then
    return jsonb_build_object('result', 'refused', 'reason', 'evidence_not_conclusive');
  end if;
  select * into att from public.registration_payment_attempts where id = _attempt_id for update;
  if not found then return jsonb_build_object('result', 'unknown_attempt'); end if;
  select * into pay from public.registration_payments where id = att.payment_id for update;

  if pay.status = 'approved' or att.status = 'paid' then
    return jsonb_build_object('result', 'already_paid');
  end if;
  if att.attempt <> pay.attempt_count or pay.status not in ('submitted','pending_verification') then
    return jsonb_build_object('result', 'refused', 'reason', 'not_current_open_attempt');
  end if;
  if _evidence = 'not_found'
     and (att.checkout_started_at is not null and att.checkout_started_at > now() - interval '20 minutes') then
    return jsonb_build_object('result', 'refused', 'reason', 'checkout_may_be_active');
  end if;

  update public.registration_payment_attempts
     set status = case when _evidence = 'verified_failed' then 'failed' else 'abandoned' end,
         failure_code = case when _evidence = 'verified_failed' then 'gateway_failed' else 'checkout_not_completed' end,
         last_verified_at = now(), updated_at = now()
   where id = att.id;
  update public.registration_payments
     set status = 'rejected',
         failure_reason = case when _evidence = 'verified_failed'
                               then 'Payment was not completed at PayU'
                               else 'Checkout was not completed' end,
         updated_at = now()
   where id = pay.id;
  insert into public.registration_payment_events (
    payment_id, registration_id, organization_id, event_type,
    from_status, to_status, provider, processing_status, processed_at, payload
  ) values (
    pay.id, pay.registration_id, pay.organization_id, 'gateway_reconcile',
    pay.status, 'rejected', pay.provider, 'processed', now(),
    jsonb_build_object('attempt', att.attempt, 'txnid', att.provider_order_id, 'evidence', _evidence));
  return jsonb_build_object('result', 'closed', 'payment_id', pay.id);
end;
$$;

-- 5. Settlement: resolve via attempt ledger, reconcile late successes --------
-- Signature unchanged. Changes vs 20260851000000:
--   a. Lookup by attempt txnid first (falls back to provider_order_id, which
--      keeps Cashfree and pre-backfill rows working).
--   b. Amount checked against the attempt's locked amount.
--   c. Non-current attempt: success -> pays the payment once (or records
--      duplicate_capture); failure/pending -> attempt row only.
--   d. failure_reason sanitized and bounded.
create or replace function public.gateway_apply_payment_webhook(
  _provider public.payment_provider,
  _provider_order_id text,
  _provider_event_id text,
  _event_type text,
  _outcome text,
  _provider_payment_id text default null,
  _provider_status text default null,
  _amount numeric default null,
  _currency text default null,
  _paid_at timestamptz default null,
  _failure_reason text default null,
  _verified boolean default true,
  _failure_code text default null,
  _payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  pay public.registration_payments;
  att public.registration_payment_attempts;
  reg public.registrations%rowtype;
  target public.payment_status;
  event_id uuid;
  confirmation jsonb := null;
  result text;
  note text := null;
  expected numeric;
  expected_currency text;
  is_current boolean := true;
begin
  if _provider_order_id is null or btrim(_provider_order_id) = '' then
    raise exception 'GATEWAY_ORDER_ID_REQUIRED' using errcode = 'check_violation';
  end if;
  if _provider_event_id is null or btrim(_provider_event_id) = '' then
    raise exception 'GATEWAY_EVENT_ID_REQUIRED' using errcode = 'check_violation';
  end if;

  -- 1. Resolve payment from the provider reference only.
  select * into att from public.registration_payment_attempts
   where provider = _provider and provider_order_id = _provider_order_id for update;
  if found then
    select * into pay from public.registration_payments where id = att.payment_id for update;
    is_current := (att.attempt = pay.attempt_count);
  else
    select * into pay from public.registration_payments
     where provider = _provider and provider_order_id = _provider_order_id for update;
  end if;
  if pay.id is null then
    return jsonb_build_object('result', 'unknown_order');
  end if;

  -- 2. Idempotent event claim.
  insert into public.registration_payment_events (
    payment_id, registration_id, organization_id, event_type,
    from_status, provider, provider_event_id, processing_status, payload
  ) values (
    pay.id, pay.registration_id, pay.organization_id, coalesce(_event_type, 'gateway_webhook'),
    pay.status, _provider, _provider_event_id, 'received',
    coalesce(_payload, '{}'::jsonb) || jsonb_build_object('attempt', att.attempt, 'current_attempt', is_current)
  )
  on conflict (provider, provider_event_id) where provider_event_id is not null
  do nothing
  returning id into event_id;
  if event_id is null then
    return jsonb_build_object('result', 'duplicate', 'payment_id', pay.id, 'payment_status', pay.status);
  end if;

  -- 3. Caller-side verification must have passed.
  if _verified is not true then
    update public.registration_payment_events
       set processing_status = 'failed', processed_at = now(),
           error_message = left(coalesce(_failure_code, 'verification_failed'), 60)
     where id = event_id;
    return jsonb_build_object('result', 'verification_failed',
      'reason', left(coalesce(_failure_code, 'verification_failed'), 60), 'payment_id', pay.id);
  end if;

  -- 4. Money: the attempt's locked amount is authoritative.
  expected := round(coalesce(att.amount, pay.amount), 2);
  expected_currency := coalesce(att.currency, pay.currency);
  if _outcome = 'paid' then
    if _amount is null or round(_amount, 2) <> expected then
      update public.registration_payment_events
         set processing_status = 'failed', processed_at = now(), error_message = 'amount_mismatch'
       where id = event_id;
      return jsonb_build_object('result', 'amount_mismatch', 'payment_id', pay.id);
    end if;
    if _currency is null or upper(_currency) <> upper(expected_currency) then
      update public.registration_payment_events
         set processing_status = 'failed', processed_at = now(), error_message = 'currency_mismatch'
       where id = event_id;
      return jsonb_build_object('result', 'currency_mismatch', 'payment_id', pay.id);
    end if;
  end if;

  target := case _outcome
              when 'paid' then 'approved'::public.payment_status
              when 'failed' then 'rejected'::public.payment_status
              when 'cancelled' then 'rejected'::public.payment_status
              when 'pending' then 'pending_verification'::public.payment_status
              when 'created' then 'pending_verification'::public.payment_status
              else null
            end;
  if target is null then
    update public.registration_payment_events
       set processing_status = 'ignored', processed_at = now(), error_message = 'unknown_provider_outcome'
     where id = event_id;
    return jsonb_build_object('result', 'unknown_outcome', 'payment_id', pay.id);
  end if;

  -- 5. Record the fact on the attempt (never downgrades a paid attempt).
  if att.id is not null and att.status <> 'paid' then
    update public.registration_payment_attempts
       set status = case target when 'approved' then 'paid'
                                when 'rejected' then 'failed'
                                else case when status in ('superseded','abandoned') then status else 'pending' end end,
           provider_payment_id = coalesce(_provider_payment_id, provider_payment_id),
           failure_code = case when target = 'rejected' then 'gateway_failed' else failure_code end,
           last_verified_at = now(), updated_at = now()
     where id = att.id;
  end if;

  -- 6. Already paid: a second capture is flagged, never re-applied. A second
  --    capture is either another attempt's reference OR another PayU
  --    transaction (mihpayid) under the same reference (hosted-page retry).
  if pay.status = 'approved' then
    if target = 'approved' and (
         (att.id is not null and pay.provider_order_id is distinct from att.provider_order_id)
         or (_provider_payment_id is not null and pay.provider_payment_id is not null
             and pay.provider_payment_id <> _provider_payment_id)
       ) then
      update public.registration_payment_events
         set processing_status = 'processed', processed_at = now(), to_status = pay.status,
             error_message = 'duplicate_capture_refund_review'
       where id = event_id;
      return jsonb_build_object('result', 'duplicate_capture', 'payment_id', pay.id,
                                'payment_status', pay.status);
    end if;
    update public.registration_payment_events
       set processing_status = case when target = 'approved' then 'processed' else 'ignored' end,
           processed_at = now(), to_status = pay.status,
           error_message = case when target = 'approved' then null else 'stale_event_ignored' end
     where id = event_id;
    return jsonb_build_object('result', case when target = 'approved' then 'already_paid' else 'stale_ignored' end,
                              'payment_id', pay.id, 'payment_status', pay.status);
  end if;

  -- 7. Non-current attempt that did not succeed: payment untouched.
  if not is_current and target <> 'approved' then
    update public.registration_payment_events
       set processing_status = 'ignored', processed_at = now(), to_status = pay.status,
           error_message = 'stale_attempt'
     where id = event_id;
    return jsonb_build_object('result', 'stale_ignored', 'payment_id', pay.id, 'payment_status', pay.status);
  end if;

  if pay.status = 'rejected' and target = 'pending_verification' then
    update public.registration_payment_events
       set processing_status = 'ignored', processed_at = now(), error_message = 'stale_event_ignored'
     where id = event_id;
    return jsonb_build_object('result', 'stale_ignored', 'payment_id', pay.id, 'payment_status', pay.status);
  end if;

  -- 8. Apply. A late success on an older attempt re-points the payment to the
  --    attempt that was actually paid (reference + amount used for refunds)
  --    and supersedes the newer open attempt.
  if not is_current and target = 'approved' then
    update public.registration_payment_attempts
       set status = 'superseded', updated_at = now()
     where payment_id = pay.id and id <> att.id and status in ('initiated','pending');
  end if;

  update public.registration_payments
     set status = target,
         provider_order_id = case when target = 'approved' and att.id is not null
                                  then att.provider_order_id else provider_order_id end,
         amount = case when target = 'approved' and att.id is not null then att.amount else amount end,
         provider_payment_id = coalesce(_provider_payment_id, provider_payment_id),
         provider_status = left(coalesce(_provider_status, provider_status), 60),
         failure_reason = case when target = 'rejected'
                               then coalesce(public.gateway_sanitize_reason(_failure_reason), 'Payment failed')
                               else failure_reason end,
         paid_at = case when target = 'approved' then coalesce(_paid_at, now()) else paid_at end,
         verified_at = case when target = 'approved' then now() else verified_at end,
         updated_at = now()
   where id = pay.id;

  if target = 'approved' then
    select * into reg from public.registrations where id = pay.registration_id;
    if found and reg.deleted_at is null
       and public.registration_transition_allowed(reg.status, 'approved') then
      note := 'Confirmed automatically by a verified ' || _provider::text || ' payment.';
      confirmation := public.organizer_confirm_registration(reg.id, note);
    end if;
    result := 'paid';
  elsif target = 'rejected' then
    result := 'failed';
  else
    result := 'pending';
  end if;

  update public.registration_payment_events
     set processing_status = 'processed', processed_at = now(), to_status = target
   where id = event_id;

  return jsonb_build_object(
    'result', result, 'payment_id', pay.id, 'registration_id', pay.registration_id,
    'from_status', pay.status, 'payment_status', target,
    'late_attempt', not is_current,
    'registration_confirmed', confirmation is not null,
    'registration_number', confirmation -> 'registration_number');
end;
$$;

-- 6. Grants: server-to-server only ------------------------------------------
revoke all on function public.gateway_claim_attempt_checkout(uuid) from public;
grant execute on function public.gateway_claim_attempt_checkout(uuid) to service_role;
revoke all on function public.gateway_close_unpaid_attempt(uuid, text) from public;
grant execute on function public.gateway_close_unpaid_attempt(uuid, text) to service_role;
revoke all on function public.gateway_apply_payment_webhook(
  public.payment_provider, text, text, text, text, text, text,
  numeric, text, timestamptz, text, boolean, text, jsonb) from public;
grant execute on function public.gateway_apply_payment_webhook(
  public.payment_provider, text, text, text, text, text, text,
  numeric, text, timestamptz, text, boolean, text, jsonb) to service_role;
revoke all on function public.gateway_prepare_payment_intent(text, public.payment_provider) from public;
grant execute on function public.gateway_prepare_payment_intent(text, public.payment_provider) to service_role;

notify pgrst, 'reload schema';

-- Rollback (manual): re-run 20260851000000 section for gateway_apply_payment_webhook
-- and 20260866000000 section for gateway_prepare_payment_intent, then:
--   drop function public.gateway_close_unpaid_attempt(uuid, text);
--   drop function public.gateway_claim_attempt_checkout(uuid);
--   drop table public.registration_payment_attempts;
