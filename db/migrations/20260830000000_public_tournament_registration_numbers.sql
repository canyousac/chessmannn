-- Public (anon) exposure of the tournament-scoped registration number.
--
-- Problem: player names are not unique. Two "Anjali Kumar" entries in the same
-- section are indistinguishable on the public pages. The tournament-scoped
-- registration number (<CODE>-<SEQ4>, e.g. U12-0004) already exists on
-- public.registrations (migration 20260829000000) and is public tournament
-- identification, but `registrations` carries PII (email, phone, dob),
-- payment state and dynamic answers and therefore has NO anon grant.
--
-- RLS is row-level, not column-level, so — exactly like
-- public_tournament_players (0012) and public_tournament_checked_in_players
-- (20260827000000) — a narrow SECURITY DEFINER read function projects the
-- single fact spectators need: player_id -> registration_number.
--
-- Nothing else leaves this function: no registration id, no public_token, no
-- status, no contact data, no payment or check-in details, no answers.
--
-- This migration adds NO table and NO column. It is additive and read-only.
-- It does not change numbering allocation, the registration workflow, the
-- check-in participant boundary, or any RLS policy.
--
-- Down:
--   drop function if exists public.public_tournament_registration_numbers(uuid);

create or replace function public.public_tournament_registration_numbers(_tournament_id uuid)
returns table (player_id uuid, registration_number text)
language sql
stable
security definer
set search_path = public
as $$
  select distinct on (r.player_id) r.player_id, r.registration_number
  from public.registrations r
  join public.tournaments t on t.id = r.tournament_id
  where r.tournament_id = _tournament_id
    and r.player_id is not null
    and r.registration_number is not null
    and r.deleted_at is null
    and r.status in ('approved', 'checked_in')
    and (
      t.is_public
      or public.is_org_member(t.organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    )
  order by r.player_id, r.submitted_at asc;
$$;

revoke all on function public.public_tournament_registration_numbers(uuid) from public;
grant execute on function public.public_tournament_registration_numbers(uuid) to anon;
grant execute on function public.public_tournament_registration_numbers(uuid) to authenticated;
grant execute on function public.public_tournament_registration_numbers(uuid) to service_role;
