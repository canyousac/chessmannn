-- Fix: organizer_request_refund failed on EVERY call.
--
-- 20260858000000 locked the sibling refund rows with
--   select sum(...), max(...) ... from registration_payment_refunds ... for update
-- Postgres rejects that (SQLSTATE 0A000: "FOR UPDATE is not allowed with
-- aggregate functions"), so the reservation raised before any refund row was
-- written and the provider (PayU / Cashfree) was never called. The app mapped
-- the unrecognised error to "The refund could not be completed."
--
-- Change: lock the sibling rows with a separate PERFORM ... FOR UPDATE, then
-- aggregate without a locking clause. The payment row is still locked FOR
-- UPDATE first, so concurrency semantics are unchanged. Nothing else in the
-- function, its signature or its grants changes.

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
  -- (Row locks cannot be combined with aggregates, so lock first, then sum.)
  perform 1
    from public.registration_payment_refunds
   where payment_id = _payment_id
     for update;

  select
    coalesce(sum(amount) filter (where status = 'succeeded'), 0),
    coalesce(sum(amount) filter (where status in ('requested', 'processing')), 0),
    coalesce(max(attempt), 0) + 1
    into succeeded_total, in_flight_total, next_attempt
    from public.registration_payment_refunds
   where payment_id = _payment_id;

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
