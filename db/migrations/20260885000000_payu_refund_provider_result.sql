-- Phase 11 — PayU refunds: provider-confirmed refund outcome (server-to-server).
--
-- No new table and no new state. PayU refund callbacks/reconciliation run as
-- service_role (no organizer session), so the existing organizer_record_refund_result
-- (which requires auth.uid()) cannot be used there. This function is the
-- service-role twin, restricted to the provider-authoritative edges only:
--   processing -> succeeded | failed
-- It never creates a refund row and never changes payment/registration status.

create or replace function public.gateway_record_refund_result(
  _refund_id uuid,
  _status text,
  _provider_refund_id text,
  _provider_status text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  refund public.registration_payment_refunds;
  pay public.registration_payments;
  target public.payment_refund_status;
begin
  if _status not in ('succeeded', 'failed') then
    raise exception 'REFUND_TRANSITION_INVALID';
  end if;
  target := _status::public.payment_refund_status;

  select * into refund from public.registration_payment_refunds where id = _refund_id for update;
  if not found then
    raise exception 'REFUND_NOT_FOUND';
  end if;

  if refund.provider_refund_id is distinct from nullif(btrim(coalesce(_provider_refund_id, '')), '') then
    raise exception 'REFUND_PROVIDER_ID_CONFLICT';
  end if;

  -- Idempotent replay of an already-recorded terminal outcome.
  if refund.status = target then
    return jsonb_build_object('refund_id', refund.id, 'status', refund.status, 'replayed', true);
  end if;

  if refund.status <> 'processing' then
    raise exception 'REFUND_TRANSITION_INVALID';
  end if;

  select * into pay from public.registration_payments where id = refund.payment_id;

  update public.registration_payment_refunds
     set status = target,
         provider_status = coalesce(nullif(btrim(coalesce(_provider_status, '')), ''), provider_status),
         decided_at = now(),
         updated_at = now()
   where id = refund.id
   returning * into refund;

  insert into public.registration_payment_events (
    payment_id, registration_id, organization_id, event_type,
    from_status, to_status, actor_id, note, payload
  ) values (
    refund.payment_id, refund.registration_id, refund.organization_id,
    case when target = 'succeeded' then 'refund_succeeded' else 'refund_failed' end,
    pay.status, pay.status, null, null,
    jsonb_build_object(
      'refund_id', refund.id,
      'refund_status', refund.status,
      'amount', refund.amount,
      'currency', refund.currency,
      'attempt', refund.attempt,
      'provider_refund_id', refund.provider_refund_id,
      'provider_status', refund.provider_status,
      'source', 'provider'
    )
  );

  return jsonb_build_object('refund_id', refund.id, 'status', refund.status, 'replayed', false);
end;
$$;

revoke all on function public.gateway_record_refund_result(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.gateway_record_refund_result(uuid, text, text, text) to service_role;

comment on function public.gateway_record_refund_result(uuid, text, text, text) is
  'Phase 11: service-role only. Records a provider-confirmed refund outcome (processing -> succeeded|failed). Never creates refunds; payment and registration untouched.';
