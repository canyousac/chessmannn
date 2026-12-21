-- Migration: 0073 - gateway webhook processing (Cashfree Phase 3)
-- Purpose: one atomic, server-to-server write path for a VERIFIED provider
--          webhook. Additive only: no table, column, enum, policy or grant
--          defined by an earlier migration is altered or dropped, and the
--          manual qr_upi path (organizer_decide_payment) is untouched.
--
-- WHY A DATABASE FUNCTION:
--   A webhook must, in ONE transaction:
--     * lock the payment row addressed by the provider order id,
--     * claim the provider event id (duplicate delivery -> no business effect),
--     * validate amount + currency against the authoritative payment row,
--     * apply a monotonic-safe payment state transition,
--     * confirm the registration through the EXISTING
--       public.organizer_confirm_registration,
--     * record the outcome in the EXISTING registration_payment_events.
--   Doing this from application code would allow a partial failure between the
--   payment update and the registration confirmation.
--
-- SECURITY BOUNDARY:
--   SECURITY DEFINER is required because the caller is the provider, not a
--   Chess Manager user: there is no auth.uid() and therefore no RLS identity.
--   The blast radius is deliberately tiny:
--     * EXECUTE is granted to service_role ONLY (never anon, never
--       authenticated) — the webhook route runs with the service role key;
--     * the function can only be reached with a provider order id that already
--       exists on a payment row, so it cannot mutate an arbitrary payment;
--     * it never accepts a registration id, a payment id or a target status
--       from the caller — the target is derived from the normalised outcome;
--     * money is re-validated inside the function; a mismatching amount or
--       currency can only produce a `failed` audit row;
--     * search_path is pinned.
--
-- IDEMPOTENCY: the Phase 1 partial unique index
--   registration_payment_events(provider, provider_event_id)
-- is the enforcement point. The insert claims the event; a redelivery loses the
-- race (or finds the row already there) and returns `duplicate` having changed
-- nothing.
--
-- Down:
--   drop function if exists public.gateway_apply_payment_webhook(
--     public.payment_provider, text, text, text, text, text, text,
--     numeric, text, timestamptz, text, boolean, text, jsonb);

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
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  pay public.registration_payments;
  reg public.registrations%rowtype;
  target public.payment_status;
  event_id uuid;
  confirmation jsonb := null;
  result text;
  note text := null;
  expected numeric;
begin
  if _provider_order_id is null or btrim(_provider_order_id) = '' then
    raise exception 'GATEWAY_ORDER_ID_REQUIRED' using errcode = 'check_violation';
  end if;
  if _provider_event_id is null or btrim(_provider_event_id) = '' then
    raise exception 'GATEWAY_EVENT_ID_REQUIRED' using errcode = 'check_violation';
  end if;

  -- 1. Resolve the Chess Manager payment FROM THE PROVIDER ORDER ID only.
  --    Nothing the webhook says about a registration is trusted.
  select * into pay
    from public.registration_payments
   where provider = _provider
     and provider_order_id = _provider_order_id
   for update;

  if not found then
    return jsonb_build_object('result', 'unknown_order');
  end if;

  -- 2. Claim the provider event. A redelivery cannot get past this point.
  insert into public.registration_payment_events (
    payment_id, registration_id, organization_id, event_type,
    from_status, provider, provider_event_id, processing_status, payload
  ) values (
    pay.id, pay.registration_id, pay.organization_id, coalesce(_event_type, 'gateway_webhook'),
    pay.status, _provider, _provider_event_id, 'received', coalesce(_payload, '{}'::jsonb)
  )
  on conflict (provider, provider_event_id) where provider_event_id is not null
  do nothing
  returning id into event_id;

  if event_id is null then
    return jsonb_build_object(
      'result', 'duplicate',
      'payment_id', pay.id,
      'payment_status', pay.status
    );
  end if;

  -- 3. Server-side verification result supplied by the caller (signature was
  --    already checked; amount/currency are re-checked below regardless).
  if _verified is not true then
    update public.registration_payment_events
       set processing_status = 'failed',
           processed_at = now(),
           error_message = left(coalesce(_failure_code, 'verification_failed'), 1000)
     where id = event_id;
    return jsonb_build_object(
      'result', 'verification_failed',
      'reason', coalesce(_failure_code, 'verification_failed'),
      'payment_id', pay.id
    );
  end if;

  -- 4. Money is authoritative on the Chess Manager side. Compared as exact
  --    2-decimal numerics, never as floating point.
  expected := round(pay.amount, 2);
  if _outcome = 'paid' then
    if _amount is null or round(_amount, 2) <> expected then
      update public.registration_payment_events
         set processing_status = 'failed', processed_at = now(),
             error_message = 'amount_mismatch'
       where id = event_id;
      return jsonb_build_object('result', 'amount_mismatch', 'payment_id', pay.id);
    end if;
    if _currency is null or upper(_currency) <> upper(pay.currency) then
      update public.registration_payment_events
         set processing_status = 'failed', processed_at = now(),
             error_message = 'currency_mismatch'
       where id = event_id;
      return jsonb_build_object('result', 'currency_mismatch', 'payment_id', pay.id);
    end if;
  end if;

  -- 5. Provider outcome -> the EXISTING payment state machine (no new states).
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
       set processing_status = 'ignored', processed_at = now(),
           error_message = 'unknown_provider_outcome'
     where id = event_id;
    return jsonb_build_object('result', 'unknown_outcome', 'payment_id', pay.id);
  end if;

  -- 6. Monotonic-safe transitions. A stale or out-of-order event can never
  --    downgrade a settled payment.
  if pay.status = 'approved' and target <> 'approved' then
    update public.registration_payment_events
       set processing_status = 'ignored', processed_at = now(),
           to_status = pay.status, error_message = 'stale_event_ignored'
     where id = event_id;
    return jsonb_build_object('result', 'stale_ignored', 'payment_id', pay.id,
                              'payment_status', pay.status);
  end if;

  if pay.status = 'approved' and target = 'approved' then
    update public.registration_payment_events
       set processing_status = 'processed', processed_at = now(), to_status = target
     where id = event_id;
    return jsonb_build_object('result', 'already_paid', 'payment_id', pay.id,
                              'payment_status', pay.status);
  end if;

  if pay.status = 'rejected' and target = 'pending_verification' then
    update public.registration_payment_events
       set processing_status = 'ignored', processed_at = now(),
           error_message = 'stale_event_ignored'
     where id = event_id;
    return jsonb_build_object('result', 'stale_ignored', 'payment_id', pay.id,
                              'payment_status', pay.status);
  end if;

  -- 7. Apply the payment fact.
  update public.registration_payments
     set status = target,
         provider_payment_id = coalesce(_provider_payment_id, provider_payment_id),
         provider_status = coalesce(_provider_status, provider_status),
         failure_reason = case when target = 'rejected'
                               then left(coalesce(_failure_reason, failure_reason), 500)
                               else failure_reason end,
         paid_at = case when target = 'approved' then coalesce(_paid_at, now()) else paid_at end,
         verified_at = case when target = 'approved' then now() else verified_at end,
         updated_at = now()
   where id = pay.id;

  -- 8. Registration confirmation ONLY after a verified, settled payment, and
  --    only through the existing confirmation function.
  if target = 'approved' then
    select * into reg from public.registrations where id = pay.registration_id;
    if found
       and reg.deleted_at is null
       and public.registration_transition_allowed(reg.status, 'approved')
    then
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
    'result', result,
    'payment_id', pay.id,
    'registration_id', pay.registration_id,
    'from_status', pay.status,
    'payment_status', target,
    'registration_confirmed', confirmation is not null,
    'registration_number', confirmation -> 'registration_number'
  );
end;
$$;

-- Server-to-server only. anon and authenticated deliberately get nothing:
-- a participant must never be able to move money state by calling an RPC.
revoke all on function public.gateway_apply_payment_webhook(
  public.payment_provider, text, text, text, text, text, text,
  numeric, text, timestamptz, text, boolean, text, jsonb) from public;
grant execute on function public.gateway_apply_payment_webhook(
  public.payment_provider, text, text, text, text, text, text,
  numeric, text, timestamptz, text, boolean, text, jsonb) to service_role;

comment on function public.gateway_apply_payment_webhook(
  public.payment_provider, text, text, text, text, text, text,
  numeric, text, timestamptz, text, boolean, text, jsonb) is
  'Applies ONE verified gateway webhook event atomically: event claim (idempotency), money re-validation, monotonic payment transition and registration confirmation. service_role only.';
