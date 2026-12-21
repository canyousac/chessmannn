-- ============================================================================
-- PayU gateway transactions: every PayU transaction id (mihpayid) seen under a
-- merchant reference (txnid).  REVIEW ONLY - NOT APPLIED.
--
-- Evidence (2026-10-23 report): PayU's hosted checkout created 3 mihpayids
-- under one txnid, and verify_payment returned only the latest one. A success
-- under an earlier mihpayid would be invisible to verify_payment, so every
-- mihpayid is recorded here and re-checked with check_payment.
--
-- Invariants
--   * Additive only; existing payment / attempt rows are never modified here.
--   * One row per (provider, provider_payment_id).
--   * State is monotonic: 'success' is sticky; a final state is never
--     overwritten by 'pending'/'unknown'.
--   * Requires 20261026000000_payu_payment_attempts (attempt_id FK).
-- Rollback: drop function public.payu_record_gateway_transaction(text, text, text, numeric, text);
--           drop table public.registration_payment_gateway_transactions;
-- ============================================================================

create table if not exists public.registration_payment_gateway_transactions (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.registration_payments(id) on delete cascade,
  attempt_id uuid references public.registration_payment_attempts(id) on delete cascade,
  provider public.payment_provider not null,
  provider_order_id text not null check (char_length(provider_order_id) between 1 and 128),
  provider_payment_id text not null check (provider_payment_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  state text not null
    check (state in ('success','failure','bounced','dropped','cancelled','pending','unknown')),
  amount numeric(12,2),
  last_source text check (last_source is null or last_source ~ '^[a-z_]{1,40}$'),
  first_seen_at timestamptz not null default now(),
  last_verified_at timestamptz not null default now(),
  unique (provider, provider_payment_id)
);

create index if not exists registration_payment_gateway_transactions_ref_idx
  on public.registration_payment_gateway_transactions(provider, provider_order_id);

-- Server-only table: no anon/authenticated access, no policies.
grant all on public.registration_payment_gateway_transactions to service_role;
alter table public.registration_payment_gateway_transactions enable row level security;

comment on table public.registration_payment_gateway_transactions is
  'One row per PayU transaction (mihpayid) under a merchant reference. service_role only.';

create or replace function public.payu_record_gateway_transaction(
  _provider_order_id text,
  _provider_payment_id text,
  _state text,
  _amount numeric default null,
  _source text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  att public.registration_payment_attempts;
  pay_id uuid;
  row_id uuid;
begin
  if _state not in ('success','failure','bounced','dropped','cancelled','pending','unknown') then
    raise exception 'GATEWAY_TXN_STATE_INVALID' using errcode = 'check_violation';
  end if;

  -- Lock order matches gateway_apply_payment_webhook: attempt row first.
  select * into att from public.registration_payment_attempts
   where provider = 'payu' and provider_order_id = _provider_order_id;
  if found then
    pay_id := att.payment_id;
  else
    select id into pay_id from public.registration_payments
     where provider = 'payu' and provider_order_id = _provider_order_id;
  end if;
  if pay_id is null then
    return jsonb_build_object('result', 'unknown_order');
  end if;

  insert into public.registration_payment_gateway_transactions as t (
    payment_id, attempt_id, provider, provider_order_id, provider_payment_id,
    state, amount, last_source
  ) values (
    pay_id, att.id, 'payu', _provider_order_id, _provider_payment_id,
    _state, round(_amount, 2), nullif(left(coalesce(_source, ''), 40), '')
  )
  on conflict (provider, provider_payment_id) do update
     set state = case
                   when t.state = 'success' then 'success'
                   when excluded.state in ('pending','unknown')
                        and t.state not in ('pending','unknown') then t.state
                   else excluded.state
                 end,
         amount = coalesce(t.amount, excluded.amount),
         last_source = excluded.last_source,
         last_verified_at = now()
   where t.provider_order_id = excluded.provider_order_id
  returning id into row_id;

  if row_id is null then
    -- Same mihpayid already recorded under a different reference: refuse.
    return jsonb_build_object('result', 'reference_conflict');
  end if;
  return jsonb_build_object('result', 'recorded', 'id', row_id);
end;
$$;

revoke all on function public.payu_record_gateway_transaction(text, text, text, numeric, text) from public;
grant execute on function public.payu_record_gateway_transaction(text, text, text, numeric, text) to service_role;
