-- Backfill attempt rows for existing PayU payments. REVIEW ONLY - NOT APPLIED.
-- Inserts into the NEW table only; reads existing payment/event rows and
-- never updates or deletes them. Safe to re-run (on conflict do nothing).
-- Source of truth: the gateway_order_created audit events (txnid, amount, attempt).
insert into public.registration_payment_attempts (
  payment_id, attempt, provider, provider_order_id, amount, currency,
  status, checkout_started_at, created_at
)
select distinct on (e.payment_id, (e.payload->>'attempt')::int)
  e.payment_id,
  (e.payload->>'attempt')::int,
  'payu'::public.payment_provider,
  e.payload->>'txnid',
  (e.payload->>'amount')::numeric,
  coalesce(e.payload->>'currency', 'INR'),
  case
    when p.status = 'approved' and p.provider_order_id = e.payload->>'txnid' then 'paid'
    when (e.payload->>'attempt')::int < p.attempt_count then 'superseded'
    when p.status = 'rejected' then 'failed'
    else 'pending'
  end,
  e.created_at,
  e.created_at
from public.registration_payment_events e
join public.registration_payments p on p.id = e.payment_id
where e.provider = 'payu'
  and e.event_type = 'gateway_order_created'
  and e.payload ? 'txnid'
  and e.payload->>'txnid' = public.payu_txnid(e.payment_id, (e.payload->>'attempt')::int)
order by e.payment_id, (e.payload->>'attempt')::int, e.created_at
on conflict do nothing;

-- Verification (read-only): every PayU payment's current reference has an attempt row.
-- select p.id from public.registration_payments p
--  left join public.registration_payment_attempts a
--    on a.payment_id = p.id and a.attempt = p.attempt_count
--  where p.provider = 'payu' and p.provider_order_id is not null and a.id is null;
