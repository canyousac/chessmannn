-- Migration: fix registration_events write access (acceptance regression).
--
-- 20260803000200_registrations.sql granted only SELECT on
-- public.registration_events and created only a SELECT policy, on the
-- assumption that every writer would be SECURITY DEFINER. In practice all
-- organizer writers are `security invoker`
-- (organizer_review_registration, registration_apply_approval,
-- registration_promote_waitlist, organizer_update_registration,
-- organizer_soft_delete_registration, organizer_resolve_duplicate,
-- organizer_import_registrations, organizer_confirm_registration,
-- organizer_decide_payment), so their audit INSERT runs as `authenticated`
-- and is rejected with:
--   new row violates row-level security policy for table "registration_events"
--
-- Additive only: no function, workflow, state machine or payment logic is
-- changed. The table stays append-only (no update/delete grant or policy).

grant insert on public.registration_events to authenticated;

drop policy if exists "registration_events_insert" on public.registration_events;

create policy "registration_events_insert" on public.registration_events
  for insert to authenticated
  with check (
    (
      public.is_org_member(organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    )
    and (actor_id is null or actor_id = auth.uid())
  );

-- Down:
-- drop policy if exists "registration_events_insert" on public.registration_events;
-- revoke insert on public.registration_events from authenticated;
