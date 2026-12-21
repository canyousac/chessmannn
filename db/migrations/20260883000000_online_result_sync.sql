-- Online Tournaments, Phase 8 — completed-game result synchronization.
--
-- Lichess stays authoritative for results, termination, colours, completion
-- and standings. These tables are a presentation cache written ONLY by the
-- server (service role) from official Lichess exports:
--   GET /api/tournament/{id}/games   GET /api/tournament/{id}/results
--   GET /api/swiss/{id}/games        GET /api/swiss/{id}/results
--   POST /api/games/export/_ids      (refresh of games first seen unfinished)
--
-- Offline rounds / pairings / results are deliberately untouched.

------------------------------------------------------------------------------
-- 1. Sync bookkeeping on the integration
------------------------------------------------------------------------------
alter table public.online_tournament_integrations
  add column if not exists last_synced_at timestamptz,
  add column if not exists last_sync_error text,
  add column if not exists sync_lock_until timestamptz,
  add column if not exists results_final boolean not null default false;

-- Atomic per-tournament lease: only one sync (cron or on-demand) at a time.
-- Returns true when the caller now holds the lease.
create or replace function public.claim_online_sync_lease(
  _integration_id uuid,
  _lease_seconds integer default 120
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed uuid;
begin
  update public.online_tournament_integrations
     set sync_lock_until = now() + make_interval(secs => greatest(_lease_seconds, 10))
   where id = _integration_id
     and (sync_lock_until is null or sync_lock_until < now())
  returning id into claimed;
  return claimed is not null;
end;
$$;

revoke all on function public.claim_online_sync_lease(uuid, integer) from public;
revoke all on function public.claim_online_sync_lease(uuid, integer) from anon, authenticated;
grant execute on function public.claim_online_sync_lease(uuid, integer) to service_role;

------------------------------------------------------------------------------
-- 2. Completed (and in-progress, seen) Lichess games
------------------------------------------------------------------------------
create table if not exists public.online_tournament_games (
  id uuid primary key default gen_random_uuid(),
  integration_id uuid not null references public.online_tournament_integrations(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  -- Idempotency key: one row per Lichess game, ever.
  lichess_game_id text not null unique
    check (lichess_game_id ~ '^[A-Za-z0-9]{8}$'),
  white_lichess_user_id text,
  black_lichess_user_id text,
  white_username text,
  black_username text,
  white_participant_id uuid references public.online_tournament_participants(id) on delete set null,
  black_participant_id uuid references public.online_tournament_participants(id) on delete set null,
  -- Lichess status name (mate, resign, timeout, draw, aborted, started, ...).
  status text not null,
  winner text check (winner in ('white', 'black')),
  -- Derived purely from status + winner: white | black | draw | void | pending.
  outcome text not null check (outcome in ('white', 'black', 'draw', 'void', 'pending')),
  finished boolean not null default false,
  rated boolean,
  started_at timestamptz,
  last_move_at timestamptz,
  synced_at timestamptz not null default now()
);

create index if not exists online_tournament_games_tournament_idx
  on public.online_tournament_games (tournament_id, started_at desc);
create index if not exists online_tournament_games_unfinished_idx
  on public.online_tournament_games (integration_id) where finished = false;

grant select on public.online_tournament_games to anon, authenticated;
grant all on public.online_tournament_games to service_role;

alter table public.online_tournament_games enable row level security;

create policy "otg_select_readable"
  on public.online_tournament_games
  for select
  to anon, authenticated
  using (public.can_read_tournament(tournament_id));
-- No insert/update/delete policy: server-only writes.

------------------------------------------------------------------------------
-- 3. Lichess standings snapshot (never recomputed locally)
------------------------------------------------------------------------------
create table if not exists public.online_tournament_standings (
  integration_id uuid not null references public.online_tournament_integrations(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  -- Lichess results expose usernames, not ids; stored lower-cased.
  lichess_username_key text not null,
  lichess_username text not null,
  rank integer not null,
  -- Arena: integer score. Swiss: points (may be fractional).
  score numeric not null,
  tie_break numeric,
  rating integer,
  performance integer,
  absent boolean not null default false,
  is_final boolean not null default false,
  synced_at timestamptz not null default now(),
  primary key (integration_id, lichess_username_key)
);

create index if not exists online_tournament_standings_rank_idx
  on public.online_tournament_standings (tournament_id, rank);

grant select on public.online_tournament_standings to anon, authenticated;
grant all on public.online_tournament_standings to service_role;

alter table public.online_tournament_standings enable row level security;

create policy "ots_select_readable"
  on public.online_tournament_standings
  for select
  to anon, authenticated
  using (public.can_read_tournament(tournament_id));
-- No insert/update/delete policy: server-only writes.

-- Rollback:
-- drop table public.online_tournament_standings;
-- drop table public.online_tournament_games;
-- drop function public.claim_online_sync_lease(uuid, integer);
-- alter table public.online_tournament_integrations
--   drop column results_final, drop column sync_lock_until,
--   drop column last_sync_error, drop column last_synced_at;
