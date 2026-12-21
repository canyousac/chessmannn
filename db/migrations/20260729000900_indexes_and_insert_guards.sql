-- Migration: 0009 - Follow-up indexes and tightened INSERT policies
-- Purpose:
--   1. Add supporting indexes on FK columns that RLS/joins will touch.
--   2. Force INSERTs to attribute ownership to the caller (auth.uid()).
-- Reversible: yes (see Down section).

-- --- Indexes ------------------------------------------------------------

create index if not exists tournaments_owner_id_idx
  on public.tournaments(owner_id);

create index if not exists rounds_bye_player_id_idx
  on public.rounds(bye_player_id);

create index if not exists results_recorded_by_idx
  on public.results(recorded_by);

create index if not exists player_round_state_opponent_id_idx
  on public.player_round_state(opponent_id);

-- --- Tighten tournaments INSERT policy ----------------------------------
-- Original policy allowed any org member/admin to insert without pinning
-- owner_id to the caller. Force owner_id = auth.uid() on insert.

drop policy if exists "tournaments_insert" on public.tournaments;

create policy "tournaments_insert"
  on public.tournaments
  for insert
  to authenticated
  with check (
    owner_id = auth.uid()
    and (
      public.is_org_member(organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    )
  );

-- --- Tighten results INSERT policy --------------------------------------
-- Force recorded_by = auth.uid() so audit attribution cannot be spoofed
-- by a client that has write access to the tournament.

drop policy if exists "results_insert" on public.results;

create policy "results_insert"
  on public.results
  for insert
  to authenticated
  with check (
    recorded_by = auth.uid()
    and exists (
      select 1 from public.pairings p
      join public.rounds r on r.id = p.round_id
      where p.id = pairing_id
        and public.can_write_tournament(r.tournament_id)
    )
  );

-- Down:
-- drop policy if exists "results_insert" on public.results;
-- create policy "results_insert" on public.results for insert to authenticated
--   with check (exists (
--     select 1 from public.pairings p
--     join public.rounds r on r.id = p.round_id
--     where p.id = pairing_id and public.can_write_tournament(r.tournament_id)
--   ));
--
-- drop policy if exists "tournaments_insert" on public.tournaments;
-- create policy "tournaments_insert" on public.tournaments for insert to authenticated
--   with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
--
-- drop index if exists public.player_round_state_opponent_id_idx;
-- drop index if exists public.results_recorded_by_idx;
-- drop index if exists public.rounds_bye_player_id_idx;
-- drop index if exists public.tournaments_owner_id_idx;
