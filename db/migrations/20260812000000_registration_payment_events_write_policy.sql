-- Migration: fix registration_payment_events write access (acceptance regression).
--
-- 20260803001100_payment_verification.sql granted only SELECT on
-- public.registration_payment_events and created only a SELECT policy, on the
-- assumption that its writer would be SECURITY DEFINER. In practice
-- organizer_decide_payment is `security invoker`, so its audit INSERT runs as
-- `authenticated` and is rejected with:
--   new row violates row-level security policy for table
--   "registration_payment_events"
--
-- Additive only: no function, payment state machine or workflow is changed.
-- The table stays append-only (no update/delete grant or policy).

grant insert on public.registration_payment_events to authenticated;

drop policy if exists "registration_payment_events_insert"
  on public.registration_payment_events;

create policy "registration_payment_events_insert" on public.registration_payment_events
  for insert to authenticated
  with check (
    (
      public.is_org_member(organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    )
    and (actor_id is null or actor_id = auth.uid())
  );

-- Down:
-- drop policy if exists "registration_payment_events_insert" on public.registration_payment_events;
-- revoke insert on public.registration_payment_events from authenticated;