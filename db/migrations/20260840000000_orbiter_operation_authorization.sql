-- Migration: 0061 - Orbiter OPERATION-level authorization (Sprint 4)
-- Purpose: make the database agree with the per-module permissions shown in the
-- Orbiter workspace. Before this migration `can_write_tournament()` granted ANY
-- live orbiter assignment write access to every tournament surface, while
-- `registrations` / `registration_checkins` / `players` were restricted to
-- academy members — so a check-in Orbiter could write results but could not
-- read the roster it was assigned to. Both directions are fixed here.
--
-- Model: staff (member/admin/owner) keep full access; an Orbiter gets exactly
-- the surfaces its live assignment holds a permission for, and structural
-- changes (enrollment, seeding, tournament settings) stay staff-only.
-- Reversible: yes (see Down).

------------------------------------------------------------------------------
-- 1. Permission-aware helpers
------------------------------------------------------------------------------

-- Modules whose permission also implies write access (mirrors
-- ORBITER_WRITABLE_PERMISSIONS in src/services/academy/operation-authorization.ts).
create or replace function public.orbiter_has_write_permission(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.orbiter_tournament_access a
    join public.orbiter_permissions p on p.access_id = a.id
    where a.tournament_id = _tournament_id
      and a.user_id = auth.uid()
      and p.permission in ('checkin', 'rounds', 'playoff', 'results')
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

-- Staff, platform admin, or an orbiter holding this exact module permission.
create or replace function public.can_read_tournament_area(
  _tournament_id uuid,
  _permission public.orbiter_permission
) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = _tournament_id
      and (public.is_org_member(t.organization_id, 'member')
        or public.has_role(auth.uid(), 'admin')
        or public.orbiter_has_permission(t.id, _permission))
  );
$$;

create or replace function public.can_write_tournament_area(
  _tournament_id uuid,
  _permission public.orbiter_permission
) returns boolean language sql stable security definer set search_path = public as $$
  select public.can_read_tournament_area(_tournament_id, _permission);
$$;

-- Staff-only surfaces (enrollment, seeding, tournament configuration).
create or replace function public.can_manage_tournament(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = _tournament_id
      and (public.is_org_member(t.organization_id, 'member')
        or public.has_role(auth.uid(), 'admin'))
  );
$$;

-- Narrowed: an orbiter with only read-oriented permissions (overview, players,
-- standings) no longer gets blanket write access to tournament data.
create or replace function public.can_write_tournament(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = _tournament_id
      and (public.is_org_member(t.organization_id, 'member')
        or public.has_role(auth.uid(), 'admin')
        or public.orbiter_has_write_permission(t.id))
  );
$$;

------------------------------------------------------------------------------
-- 2. Rounds + pairings: 'rounds' permission
------------------------------------------------------------------------------

drop policy if exists "rounds_insert" on public.rounds;
create policy "rounds_insert" on public.rounds for insert to authenticated
  with check (public.can_write_tournament_area(tournament_id, 'rounds'));

drop policy if exists "rounds_update" on public.rounds;
create policy "rounds_update" on public.rounds for update to authenticated
  using (public.can_write_tournament_area(tournament_id, 'rounds'))
  with check (public.can_write_tournament_area(tournament_id, 'rounds'));

drop policy if exists "rounds_delete" on public.rounds;
create policy "rounds_delete" on public.rounds for delete to authenticated
  using (public.can_write_tournament_area(tournament_id, 'rounds'));

drop policy if exists "pairings_insert" on public.pairings;
create policy "pairings_insert" on public.pairings for insert to authenticated
  with check (exists (
    select 1 from public.rounds r
    where r.id = round_id and public.can_write_tournament_area(r.tournament_id, 'rounds')
  ));

drop policy if exists "pairings_update" on public.pairings;
create policy "pairings_update" on public.pairings for update to authenticated
  using (exists (
    select 1 from public.rounds r
    where r.id = round_id and public.can_write_tournament_area(r.tournament_id, 'rounds')
  ))
  with check (exists (
    select 1 from public.rounds r
    where r.id = round_id and public.can_write_tournament_area(r.tournament_id, 'rounds')
  ));

drop policy if exists "pairings_delete" on public.pairings;
create policy "pairings_delete" on public.pairings for delete to authenticated
  using (exists (
    select 1 from public.rounds r
    where r.id = round_id and public.can_write_tournament_area(r.tournament_id, 'rounds')
  ));

------------------------------------------------------------------------------
-- 3. Results: 'results' permission
------------------------------------------------------------------------------

drop policy if exists "results_insert" on public.results;
create policy "results_insert" on public.results for insert to authenticated
  with check (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    where p.id = pairing_id and public.can_write_tournament_area(r.tournament_id, 'results')
  ));

drop policy if exists "results_update" on public.results;
create policy "results_update" on public.results for update to authenticated
  using (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    where p.id = pairing_id and public.can_write_tournament_area(r.tournament_id, 'results')
  ))
  with check (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    where p.id = pairing_id and public.can_write_tournament_area(r.tournament_id, 'results')
  ));

drop policy if exists "results_delete" on public.results;
create policy "results_delete" on public.results for delete to authenticated
  using (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    where p.id = pairing_id and public.can_write_tournament_area(r.tournament_id, 'results')
  ));

------------------------------------------------------------------------------
-- 4. Playoffs: 'playoff' permission
------------------------------------------------------------------------------

drop policy if exists "playoffs_insert" on public.playoffs;
create policy "playoffs_insert" on public.playoffs for insert to authenticated
  with check (public.can_write_tournament_area(tournament_id, 'playoff'));

drop policy if exists "playoffs_update" on public.playoffs;
create policy "playoffs_update" on public.playoffs for update to authenticated
  using (public.can_write_tournament_area(tournament_id, 'playoff'))
  with check (public.can_write_tournament_area(tournament_id, 'playoff'));

drop policy if exists "playoffs_delete" on public.playoffs;
create policy "playoffs_delete" on public.playoffs for delete to authenticated
  using (public.can_write_tournament_area(tournament_id, 'playoff'));

drop policy if exists "playoff_players_insert" on public.playoff_players;
create policy "playoff_players_insert" on public.playoff_players for insert to authenticated
  with check (exists (
    select 1 from public.playoffs p
    where p.id = playoff_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ));

drop policy if exists "playoff_players_update" on public.playoff_players;
create policy "playoff_players_update" on public.playoff_players for update to authenticated
  using (exists (
    select 1 from public.playoffs p
    where p.id = playoff_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ))
  with check (exists (
    select 1 from public.playoffs p
    where p.id = playoff_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ));

drop policy if exists "playoff_players_delete" on public.playoff_players;
create policy "playoff_players_delete" on public.playoff_players for delete to authenticated
  using (exists (
    select 1 from public.playoffs p
    where p.id = playoff_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ));

drop policy if exists "playoff_rounds_insert" on public.playoff_rounds;
create policy "playoff_rounds_insert" on public.playoff_rounds for insert to authenticated
  with check (exists (
    select 1 from public.playoffs p
    where p.id = playoff_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ));

drop policy if exists "playoff_rounds_update" on public.playoff_rounds;
create policy "playoff_rounds_update" on public.playoff_rounds for update to authenticated
  using (exists (
    select 1 from public.playoffs p
    where p.id = playoff_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ))
  with check (exists (
    select 1 from public.playoffs p
    where p.id = playoff_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ));

drop policy if exists "playoff_rounds_delete" on public.playoff_rounds;
create policy "playoff_rounds_delete" on public.playoff_rounds for delete to authenticated
  using (exists (
    select 1 from public.playoffs p
    where p.id = playoff_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ));

drop policy if exists "playoff_matches_insert" on public.playoff_matches;
create policy "playoff_matches_insert" on public.playoff_matches for insert to authenticated
  with check (exists (
    select 1 from public.playoff_rounds pr
    join public.playoffs p on p.id = pr.playoff_id
    where pr.id = playoff_round_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ));

drop policy if exists "playoff_matches_update" on public.playoff_matches;
create policy "playoff_matches_update" on public.playoff_matches for update to authenticated
  using (exists (
    select 1 from public.playoff_rounds pr
    join public.playoffs p on p.id = pr.playoff_id
    where pr.id = playoff_round_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ))
  with check (exists (
    select 1 from public.playoff_rounds pr
    join public.playoffs p on p.id = pr.playoff_id
    where pr.id = playoff_round_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ));

drop policy if exists "playoff_matches_delete" on public.playoff_matches;
create policy "playoff_matches_delete" on public.playoff_matches for delete to authenticated
  using (exists (
    select 1 from public.playoff_rounds pr
    join public.playoffs p on p.id = pr.playoff_id
    where pr.id = playoff_round_id and public.can_write_tournament_area(p.tournament_id, 'playoff')
  ));

------------------------------------------------------------------------------
-- 5. Enrollment + participant state: staff only
------------------------------------------------------------------------------

drop policy if exists "tp_insert" on public.tournament_players;
create policy "tp_insert" on public.tournament_players for insert to authenticated
  with check (public.can_manage_tournament(tournament_id));

drop policy if exists "tp_update" on public.tournament_players;
create policy "tp_update" on public.tournament_players for update to authenticated
  using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

drop policy if exists "tp_delete" on public.tournament_players;
create policy "tp_delete" on public.tournament_players for delete to authenticated
  using (public.can_manage_tournament(tournament_id));

------------------------------------------------------------------------------
-- 6. Reads an assigned Orbiter genuinely needs
------------------------------------------------------------------------------

-- Player identity for pairings, standings and the roster module.
drop policy if exists "players_select_orbiter" on public.players;
create policy "players_select_orbiter" on public.players for select to authenticated
  using (exists (
    select 1 from public.tournament_players tp
    where tp.player_id = players.id
      and public.orbiter_has_tournament_access(tp.tournament_id)
  ));

-- Check-in roster: registrations of the assigned tournament only, and only
-- with the 'checkin' or 'players' permission.
drop policy if exists "registrations_select_orbiter" on public.registrations;
create policy "registrations_select_orbiter" on public.registrations for select to authenticated
  using (
    tournament_id is not null
    and (public.orbiter_has_permission(tournament_id, 'checkin')
      or public.orbiter_has_permission(tournament_id, 'players'))
  );

-- Payment status shown on the check-in card (read-only, no payment actions).
drop policy if exists "registration_payments_select_orbiter" on public.registration_payments;
create policy "registration_payments_select_orbiter" on public.registration_payments
  for select to authenticated
  using (exists (
    select 1 from public.registrations r
    where r.id = registration_id
      and r.tournament_id is not null
      and public.orbiter_has_permission(r.tournament_id, 'checkin')
  ));

-- Attendance itself: read + mark + undo with the 'checkin' permission.
drop policy if exists "registration_checkins_select_orbiter" on public.registration_checkins;
create policy "registration_checkins_select_orbiter" on public.registration_checkins
  for select to authenticated
  using (
    tournament_id is not null
    and (public.orbiter_has_permission(tournament_id, 'checkin')
      or public.orbiter_has_permission(tournament_id, 'players'))
  );

drop policy if exists "registration_checkins_insert_orbiter" on public.registration_checkins;
create policy "registration_checkins_insert_orbiter" on public.registration_checkins
  for insert to authenticated
  with check (
    tournament_id is not null
    and public.orbiter_has_permission(tournament_id, 'checkin')
  );

drop policy if exists "registration_checkins_update_orbiter" on public.registration_checkins;
create policy "registration_checkins_update_orbiter" on public.registration_checkins
  for update to authenticated
  using (
    tournament_id is not null
    and public.orbiter_has_permission(tournament_id, 'checkin')
  )
  with check (
    tournament_id is not null
    and public.orbiter_has_permission(tournament_id, 'checkin')
  );

-- Down:
-- drop policy "registration_checkins_update_orbiter" on public.registration_checkins;
-- drop policy "registration_checkins_insert_orbiter" on public.registration_checkins;
-- drop policy "registration_checkins_select_orbiter" on public.registration_checkins;
-- drop policy "registration_payments_select_orbiter" on public.registration_payments;
-- drop policy "registrations_select_orbiter" on public.registrations;
-- drop policy "players_select_orbiter" on public.players;
-- restore tp_insert/tp_update/tp_delete with can_write_tournament(tournament_id);
-- restore rounds/pairings/results/playoff* policies with can_write_tournament(...);
-- restore can_write_tournament() to the 20260838000000 definition;
-- drop function public.can_manage_tournament(uuid);
-- drop function public.can_write_tournament_area(uuid, public.orbiter_permission);
-- drop function public.can_read_tournament_area(uuid, public.orbiter_permission);
-- drop function public.orbiter_has_write_permission(uuid);
