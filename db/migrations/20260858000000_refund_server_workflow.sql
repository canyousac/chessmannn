-- Migration: 0080 - refund server workflow (Phase 8.4)
-- Purpose: make refund CREATION and refund RESULT RECORDING atomic,
--          authorized and concurrency-safe inside the database, so the
--          server workflow in src/services/payment/refund.server.ts never has
--          to compute a refundable balance from an unlocked read.
--
-- SCOPE RULES OBSERVED:
--   * additive only — no existing table, column, index, policy, grant, trigger
--     or function is altered or dropped;
--   * registration_payments is READ (and row-locked) but its status is never
--     written: a refunded payment stays `approved`;
--   * registrations are never touched: a refund does not withdraw or cancel an
--     enrolment;
--   * no new audit system: refund events are written to the existing
--     public.registration_payment_events with the refund id in the payload;
--   * no Cashfree-specific logic here. The provider call happens in TypeScript,
--     between the two functions below.
--
-- MIRRORS src/lib/payment/refund.ts (Phase 8.1) exactly:
--   remaining = payment.amount - succeeded refunds - in-flight refunds
--   in-flight = requested | processing
--   legal transitions: requested->processing, requested->cancelled,
--                      processing->succeeded, processing->failed
--   a terminal refund is never reopened; a retry is a NEW attempt row.
--
-- MONEY: numeric(10,2) only. The TypeScript layer works in integer paise and
-- converts at this boundary; no float arithmetic exists on either side.

-- ---------------------------------------------------------------------------
-- 1. Request one refund attempt (reservation)
-- ---------------------------------------------------------------------------
-- Locks the payment row FOR UPDATE, so two concurrent organizers cannot both
-- see the same remaining balance. Everything the Phase 8.1 domain checks is
-- re-checked here, because the server is the authority and the browser is not.

create or replace function public.organizer_request_refund(
  _payment_id uuid,
  _amount numeric,
  _currency text,
  _reason text,
  _internal_note text default null,
  _idempotency_key text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  pay public.registration_payments;
  existing public.registration_payment_refunds;
  succeeded_total numeric := 0;
  in_flight_total numeric := 0;
  remaining numeric := 0;
  next_attempt integer := 1;
  key text;
  refund public.registration_payment_refunds;
begin
  if auth.uid() is null then
    raise exception 'REFUND_UNAUTHENTICATED';
  end if;

  -- The payment row is the money fact AND the concurrency lock.
  select * into pay from public.registration_payments where id = _payment_id for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  -- Authorization: organization admin (or platform admin). Same role model as
  -- every other organizer decision; no new authorization system.
  if not (
    public.is_org_member(pay.organization_id, 'admin')
    or public.has_role(auth.uid(), 'admin')
  ) then
    raise exception 'REFUND_NOT_AUTHORIZED';
  end if;

  -- Idempotent replay: the SAME key always returns the SAME refund, and never
  -- creates a second one. A key reused with different money is a conflict.
  if coalesce(btrim(_idempotency_key), '') <> '' then
    select * into existing
      from public.registration_payment_refunds
     where provider_idempotency_key = btrim(_idempotency_key)
     for update;
    if found then
      if existing.payment_id <> _payment_id
         or existing.amount <> round(_amount, 2)
         or existing.currency <> upper(btrim(_currency)) then
        raise exception 'REFUND_IDEMPOTENCY_CONFLICT';
      end if;
      return jsonb_build_object(
        'created', false,
        'refund_id', existing.id,
        'payment_id', existing.payment_id,
        'status', existing.status,
        'amount', existing.amount,
        'currency', existing.currency,
        'attempt', existing.attempt,
        'provider', existing.provider,
        'method', existing.method,
        'idempotency_key', existing.provider_idempotency_key,
        'provider_refund_id', existing.provider_refund_id,
        'provider_order_id', pay.provider_order_id,
        'provider_payment_id', pay.provider_payment_id,
        'remaining_amount', null
      );
    end if;
  end if;

  -- Only money that was actually collected can come back.
  if pay.status <> 'approved' then
    raise exception 'PAYMENT_NOT_APPROVED';
  end if;

  -- Phase 8.4 executes GATEWAY refunds only. A manual (qr_upi / bank transfer)
  -- payment is refunded by a human outside the system and merely recorded, so
  -- it can never enter this path.
  if pay.method <> 'gateway' then
    raise exception 'REFUND_MANUAL_PAYMENT';
  end if;

  if _amount is null or round(_amount, 2) <= 0 then
    raise exception 'REFUND_INVALID_AMOUNT';
  end if;

  if upper(btrim(coalesce(_currency, ''))) <> upper(pay.currency) then
    raise exception 'REFUND_CURRENCY_MISMATCH';
  end if;

  if coalesce(btrim(_reason), '') = '' then
    raise exception 'REFUND_REASON_REQUIRED';
  end if;

  -- Lock the sibling refund rows too: the balance is derived from them.
  select
    coalesce(sum(amount) filter (where status = 'succeeded'), 0),
    coalesce(sum(amount) filter (where status in ('requested', 'processing')), 0),
    coalesce(max(attempt), 0) + 1
    into succeeded_total, in_flight_total, next_attempt
    from public.registration_payment_refunds
   where payment_id = _payment_id
     for update;

  -- A refund still in flight must be reconciled, never re-issued: a lost
  -- provider response is not a reason to send more money.
  if in_flight_total > 0 then
    raise exception 'REFUND_ALREADY_PROCESSING';
  end if;

  remaining := pay.amount - succeeded_total - in_flight_total;
  if remaining <= 0 then
    raise exception 'PAYMENT_NOT_REFUNDABLE';
  end if;
  if round(_amount, 2) > remaining then
    raise exception 'REFUND_AMOUNT_EXCEEDS_REMAINING';
  end if;

  -- Deterministic key, mirroring buildRefundIdempotencyKey().
  key := coalesce(
    nullif(btrim(_idempotency_key), ''),
    'cm_' || _payment_id::text || '_r' || next_attempt::text
  );

  insert into public.registration_payment_refunds (
    payment_id, registration_id, organization_id, tournament_id,
    provider, method, amount, currency, status, reason, internal_note,
    requested_by, provider_idempotency_key, attempt
  ) values (
    pay.id, pay.registration_id, pay.organization_id, pay.tournament_id,
    pay.provider, pay.method, round(_amount, 2), upper(btrim(_currency)),
    'requested', btrim(_reason), nullif(btrim(coalesce(_internal_note, '')), ''),
    auth.uid(), key, next_attempt
  )
  returning * into refund;

  -- Existing audit table; the refund id travels in the payload.
  insert into public.registration_payment_events (
    payment_id, registration_id, organization_id, event_type,
    from_status, to_status, actor_id, note, payload
  ) values (
    pay.id, pay.registration_id, pay.organization_id, 'refund_requested',
    pay.status, pay.status, auth.uid(), refund.reason,
    jsonb_build_object(
      'refund_id', refund.id,
      'refund_status', refund.status,
      'amount', refund.amount,
      'currency', refund.currency,
      'attempt', refund.attempt,
      'idempotency_key', refund.provider_idempotency_key
    )
  );

  return jsonb_build_object(
    'created', true,
    'refund_id', refund.id,
    'payment_id', refund.payment_id,
    'status', refund.status,
    'amount', refund.amount,
    'currency', refund.currency,
    'attempt', refund.attempt,
    'provider', refund.provider,
    'method', refund.method,
    'idempotency_key', refund.provider_idempotency_key,
    'provider_refund_id', refund.provider_refund_id,
    'provider_order_id', pay.provider_order_id,
    'provider_payment_id', pay.provider_payment_id,
    'remaining_amount', remaining - refund.amount
  );
end;
$$;

revoke all on function public.organizer_request_refund(uuid, numeric, text, text, text, text) from public;
grant execute on function public.organizer_request_refund(uuid, numeric, text, text, text, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Record the provider outcome
-- ---------------------------------------------------------------------------
-- Called once the provider answered (or explicitly did not). Never invents a
-- state: `unknown` is recorded by the caller as `processing`, which keeps the
-- money reserved until a human or a reconciliation sweep resolves it.

create or replace function public.organizer_record_refund_result(
  _refund_id uuid,
  _status text,
  _provider_refund_id text default null,
  _provider_status text default null,
  _note text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  refund public.registration_payment_refunds;
  pay public.registration_payments;
  target public.payment_refund_status;
  event_type text;
begin
  if auth.uid() is null then
    raise exception 'REFUND_UNAUTHENTICATED';
  end if;

  select * into refund from public.registration_payment_refunds where id = _refund_id for update;
  if not found then
    raise exception 'REFUND_NOT_FOUND';
  end if;

  select * into pay from public.registration_payments where id = refund.payment_id for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  if not (
    public.is_org_member(refund.organization_id, 'admin')
    or public.has_role(auth.uid(), 'admin')
  ) then
    raise exception 'REFUND_NOT_AUTHORIZED';
  end if;

  if _status not in ('processing', 'succeeded', 'failed', 'cancelled') then
    raise exception 'REFUND_TRANSITION_INVALID';
  end if;
  target := _status::public.payment_refund_status;

  -- Mirror of src/lib/payment/refund.ts. `requested -> succeeded|failed`
  -- passes THROUGH processing (the row was in flight for the duration of the
  -- provider call), so no illegal edge is introduced.
  if not (
    (refund.status = 'requested' and target in ('processing', 'succeeded', 'failed', 'cancelled'))
    or (refund.status = 'processing' and target in ('succeeded', 'failed'))
  ) then
    raise exception 'REFUND_TRANSITION_INVALID';
  end if;

  if target = 'cancelled' and refund.status <> 'requested' then
    raise exception 'REFUND_TRANSITION_INVALID';
  end if;

  event_type := case target
    when 'processing' then 'refund_processing'
    when 'succeeded' then 'refund_succeeded'
    when 'failed' then 'refund_failed'
    else 'refund_cancelled'
  end;

  begin
    update public.registration_payment_refunds
       set status = target,
           provider_refund_id = coalesce(nullif(btrim(coalesce(_provider_refund_id, '')), ''),
                                         provider_refund_id),
           provider_status = coalesce(nullif(btrim(coalesce(_provider_status, '')), ''),
                                      provider_status),
           internal_note = coalesce(nullif(btrim(coalesce(_note, '')), ''), internal_note),
           decided_at = case when target in ('succeeded', 'failed', 'cancelled')
                             then now() else decided_at end,
           updated_at = now()
     where id = refund.id
     returning * into refund;
  exception when unique_violation then
    raise exception 'REFUND_PROVIDER_ID_CONFLICT';
  end;

  insert into public.registration_payment_events (
    payment_id, registration_id, organization_id, event_type,
    from_status, to_status, actor_id, note, payload
  ) values (
    refund.payment_id, refund.registration_id, refund.organization_id, event_type,
    pay.status, pay.status, auth.uid(), nullif(btrim(coalesce(_note, '')), ''),
    jsonb_build_object(
      'refund_id', refund.id,
      'refund_status', refund.status,
      'amount', refund.amount,
      'currency', refund.currency,
      'attempt', refund.attempt,
      'provider_refund_id', refund.provider_refund_id,
      'provider_status', refund.provider_status
    )
  );

  -- The payment and the registration are deliberately NOT updated here.
  return jsonb_build_object(
    'refund_id', refund.id,
    'payment_id', refund.payment_id,
    'status', refund.status,
    'amount', refund.amount,
    'currency', refund.currency,
    'attempt', refund.attempt,
    'provider_refund_id', refund.provider_refund_id,
    'provider_status', refund.provider_status,
    'payment_status', pay.status
  );
end;
$$;

revoke all on function public.organizer_record_refund_result(uuid, text, text, text, text) from public;
grant execute on function public.organizer_record_refund_result(uuid, text, text, text, text)
  to authenticated, service_role;

comment on function public.organizer_request_refund(uuid, numeric, text, text, text, text) is
  'Phase 8.4: atomically reserves one refund attempt against a locked payment row. Mirrors src/lib/payment/refund.ts; never changes payment or registration status.';
comment on function public.organizer_record_refund_result(uuid, text, text, text, text) is
  'Phase 8.4: records a provider refund outcome on an existing refund row. Legal transitions only; payment and registration stay untouched.';
