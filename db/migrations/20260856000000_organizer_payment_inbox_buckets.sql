-- Phase 7.5 — organizer inbox buckets in the stats aggregate.
--
-- Classification only. No new payment status, no enum change, no table change,
-- no transition: `organizer_decide_payment` and the Phase 7.2 gateway guard
-- (PAYMENT_GATEWAY_NOT_MANUAL) are untouched, and manual UPI/QR verification
-- behaves exactly as before.
--
-- Why: the original aggregate read status alone, so `submitted` counted as
-- "needs re-upload". For a gateway (Cashfree) payment `submitted` means the
-- participant has not finished checkout — "awaiting payment" — and a gateway
-- payment must never appear in a manual verification bucket.
--
-- The legacy keys stay for compatibility. `needs_reupload` and `pending` are
-- narrowed to manual payments, which is what they always meant to organizers.

create or replace function public.organizer_payment_stats(_tournament_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with scoped as (
    select
      p.status,
      coalesce(p.method::text, '') = 'gateway' as is_gateway
    from public.registration_payments p
    where p.tournament_id = _tournament_id
  )
  select jsonb_build_object(
    -- Phase 7.5 organizer buckets.
    'all', count(*),
    'manual_verification', count(*) filter (
      where not is_gateway and status = 'pending_verification'
    ),
    'awaiting_payment', count(*) filter (
      where is_gateway and status in ('submitted', 'pending_verification')
    ),
    'paid', count(*) filter (where status = 'approved'),
    'failed', count(*) filter (where status = 'rejected'),
    'needs_reupload', count(*) filter (where not is_gateway and status = 'submitted'),
    -- Legacy keys.
    'pending', count(*) filter (where not is_gateway and status = 'pending_verification'),
    'approved', count(*) filter (where status = 'approved'),
    'rejected', count(*) filter (where status = 'rejected'),
    'total', count(*)
  )
  from scoped;
$$;

revoke all on function public.organizer_payment_stats(uuid) from public;
grant execute on function public.organizer_payment_stats(uuid) to authenticated, service_role;
