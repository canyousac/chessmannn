-- Backfill PayU gateway transactions (mihpayids) from existing audit events.
-- REVIEW ONLY - NOT APPLIED. Run after 20261027000000 and the attempts backfill.
-- Inserts into the NEW table only; never updates or deletes existing rows.
-- Safe to re-run: on conflict do nothing.
--
-- Source: registration_payment_events written by the return/webhook/status-check
-- paths, whose payload carries txnid + mihpayid + PayU status fields.
-- State uses the same rules as classifyPayuStatus (src/lib/payment/payu/response.ts).
-- Ambiguous rows become 'unknown' (never final) so the next status check
-- re-verifies them with check_payment instead of trusting history.

with ev as (
  select distinct on (e.payload->>'mihpayid')
    e.payment_id,
    e.payload->>'txnid' as txnid,
    e.payload->>'mihpayid' as mihpayid,
    lower(coalesce(e.payload->>'verify_status', e.payload->>'response_status', '')) as s,
    lower(coalesce(e.payload->>'verify_unmappedstatus', e.payload->>'response_unmappedstatus', '')) as u,
    nullif(coalesce(e.payload->>'verify_amount', e.payload->>'response_amount'), '') as amt,
    e.created_at
  from public.registration_payment_events e
  where e.provider = 'payu'
    and e.payload ? 'txnid'
    and e.payload->>'mihpayid' ~ '^[A-Za-z0-9_-]{1,64}$'
  order by e.payload->>'mihpayid', e.created_at desc
)
insert into public.registration_payment_gateway_transactions (
  payment_id, attempt_id, provider, provider_order_id, provider_payment_id,
  state, amount, last_source, first_seen_at, last_verified_at
)
select
  ev.payment_id,
  a.id,
  'payu',
  ev.txnid,
  ev.mihpayid,
  case
    when ev.s = 'success' and ev.u in ('', 'captured') then 'success'
    when ev.s in ('failure', 'failed') and ev.u = 'bounced' then 'bounced'
    when ev.s in ('failure', 'failed') and ev.u = 'dropped' then 'dropped'
    when ev.s in ('failure', 'failed') and ev.u in ('usercancelled', 'cancelled') then 'cancelled'
    when ev.s in ('failure', 'failed') then 'failure'
    when ev.s in ('pending', 'in progress', 'initiated') then 'pending'
    else 'unknown'
  end,
  case when ev.amt ~ '^\d+(\.\d{1,2})?$' then ev.amt::numeric end,
  'backfill',
  ev.created_at,
  ev.created_at
from ev
left join public.registration_payment_attempts a
  on a.provider = 'payu' and a.provider_order_id = ev.txnid
where ev.payment_id is not null
on conflict do nothing;

-- Report (read-only): events whose reference does not map to an attempt row,
-- and payments with more than one PayU transaction under one reference.
-- select t.provider_order_id, t.provider_payment_id
--   from public.registration_payment_gateway_transactions t
--  where t.attempt_id is null;
-- select provider_order_id, count(*) as txns,
--        count(*) filter (where state = 'success') as successes
--   from public.registration_payment_gateway_transactions
--  group by 1 having count(*) > 1 order by successes desc, txns desc;
