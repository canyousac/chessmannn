-- Phase 6.0 Sprint 6 — public (anon) resolution of the checked-in participant set.
--
-- The public tournament view must respect the same participant boundary as the
-- organizer: only players who actually checked in are active participants.
-- `registration_checkins` / `registrations` / `registration_payments` carry PII
-- and payment data and therefore have NO anon grant, so a narrow SECURITY
-- DEFINER function projects the single fact spectators need: the player id.
--
-- No status, no payment state, no registration answers, no contact data leave
-- this function. It adds no table and no column; it is additive and read-only.
--
-- The eligibility predicate mirrors src/lib/checkin/pairing-pool.ts
-- (ATTENDANCE_CONFIRMED_STATUSES / ATTENDANCE_INACTIVE_STATUSES /
-- isPaymentSettled). Keep the two in sync if those lists ever change.
--
-- Payment semantics: `isPaymentSettled` treats a missing payment row (null) as
-- settled — that is how free / payment-not-required tournaments are expressed —
-- and otherwise requires a settled status. The `payment_status` enum in this
-- database has exactly: submitted, pending_verification, approved, rejected.
-- `approved` is therefore the only settled value; submitted /
-- pending_verification / rejected are excluded.
--
-- Down:
--   drop function if exists public.public_tournament_checked_in_players(uuid);

create or replace function public.public_tournament_checked_in_players(_tournament_id uuid)
returns table (player_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select distinct r.player_id
  from public.registrations r
  join public.tournaments t on t.id = r.tournament_id
  join public.registration_checkins c on c.registration_id = r.id
  left join lateral (
    select p.status
    from public.registration_payments p
    where p.registration_id = r.id
    order by p.created_at desc
    limit 1
  ) pay on true
  where r.tournament_id = _tournament_id
    and r.player_id is not null
    and c.checked_in = true
    and r.status in ('approved', 'checked_in')
    and (pay.status is null or pay.status = 'approved')
    and (
      t.is_public
      or public.is_org_member(t.organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    );
$$;

revoke all on function public.public_tournament_checked_in_players(uuid) from public;
grant execute on function public.public_tournament_checked_in_players(uuid) to anon;
grant execute on function public.public_tournament_checked_in_players(uuid) to authenticated;
grant execute on function public.public_tournament_checked_in_players(uuid) to service_role;

-- Whether the tournament uses check-in at all (i.e. has any registrations).
-- Returns a bare count so the public snapshot can fall back to the enrolment
-- pool for directly-enrolled/imported events without exposing any row data.
create or replace function public.public_tournament_registration_count(_tournament_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int
  from public.registrations r
  join public.tournaments t on t.id = r.tournament_id
  where r.tournament_id = _tournament_id
    and (
      t.is_public
      or public.is_org_member(t.organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    );
$$;

revoke all on function public.public_tournament_registration_count(uuid) from public;
grant execute on function public.public_tournament_registration_count(uuid) to anon;
grant execute on function public.public_tournament_registration_count(uuid) to authenticated;
grant execute on function public.public_tournament_registration_count(uuid) to service_role;
