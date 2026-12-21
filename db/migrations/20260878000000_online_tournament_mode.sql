-- Migration: 0099 - Online tournament mode + provider integration records
--            (Online Tournaments, Phase 2 — DATA MODEL ONLY)
--
-- Purpose:
--   1. Let a ChessManager tournament declare whether it is played offline (over
--      the board, the only thing that existed until now) or online on an
--      external platform.
--   2. Record the relationship between one ChessManager tournament and the
--      external tournament that represents it on a provider (Lichess today).
--
-- What this migration deliberately does NOT do:
--   * It does not create, start or contact an external tournament. Nothing here
--     calls a provider API; the `status` values below describe only how far the
--     *link* has got, never the state of a remote event.
--   * It does not store credentials. Lichess access tokens live exactly where
--     Phase 1 put them (public.player_lichess_accounts.access_token_encrypted)
--     and nowhere else. This migration adds no token column of any kind.
--   * It does not touch tournaments, rounds, pairings, results, registrations
--     or players beyond adding one defaulted column to public.tournaments.
--
-- Backward compatibility:
--   `tournaments.mode` is NOT NULL DEFAULT 'offline', so every existing row
--   becomes 'offline' and every existing INSERT that omits the column keeps
--   working unchanged. No existing column, constraint, index, grant, policy or
--   row is dropped or rewritten.
--
-- Reversible: yes (see Down at the end).

------------------------------------------------------------------------------
-- 1. Enums (project convention: constrained enum types, not free text)
------------------------------------------------------------------------------

-- How the games are played. Intentionally two values: anything finer belongs to
-- the provider integration record, not to the tournament header.
do $$ begin
  create type public.tournament_mode as enum ('offline', 'online');
exception when duplicate_object then null; end $$;

-- Extensible by design: `alter type public.online_provider add value '<name>'`
-- is all a future provider needs. Only 'lichess' is used today.
do $$ begin
  create type public.online_provider as enum ('lichess');
exception when duplicate_object then null; end $$;

-- The external tournament's format on the provider. Lichess distinguishes Swiss
-- from Arena, and later phases pair differently for each, so the distinction is
-- recorded from the start. 'unspecified' is the honest Phase 2 default: no
-- external tournament exists yet, so no format has been chosen.
do $$ begin
  create type public.online_tournament_format as enum ('unspecified', 'swiss', 'arena');
exception when duplicate_object then null; end $$;

-- Lifecycle of the *integration record*, not of a remote tournament:
--   draft     - the organizer marked the tournament online; nothing external
--               exists yet. This is the only status Phase 2 can produce.
--   linking   - a later phase has begun creating the external tournament
--               (reserved so retries have a state to be idempotent against).
--   linked    - an external tournament exists and external_tournament_id holds
--               its identity.
--   failed    - a later phase tried to link and gave up; kept for diagnosis.
--   detached  - the link was deliberately abandoned. Detached rows are history
--               and are excluded from the "one active integration" rule.
do $$ begin
  create type public.online_integration_status as enum
    ('draft', 'linking', 'linked', 'failed', 'detached');
exception when duplicate_object then null; end $$;

------------------------------------------------------------------------------
-- 2. Tournament mode
------------------------------------------------------------------------------

alter table public.tournaments
  add column if not exists mode public.tournament_mode not null default 'offline';

comment on column public.tournaments.mode is
  'offline = over the board (default, historical behaviour); online = played on an external provider. See public.online_tournament_integrations.';

-- Only useful for finding the (initially rare) online tournaments.
create index if not exists tournaments_mode_online_idx
  on public.tournaments (mode) where mode = 'online';

------------------------------------------------------------------------------
-- 3. Provider integration records
------------------------------------------------------------------------------

create table if not exists public.online_tournament_integrations (
  id uuid primary key default gen_random_uuid(),
  -- The ChessManager tournament this link belongs to. Cascade: deleting a
  -- tournament removes its integration record, matching every other child
  -- table of public.tournaments.
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  provider public.online_provider not null default 'lichess',
  -- The provider's own identity for the external tournament. NULL until a
  -- later phase actually creates it.
  external_tournament_id text,
  external_tournament_type public.online_tournament_format not null default 'unspecified',
  status public.online_integration_status not null default 'draft',
  -- Provider-shaped, non-authoritative details that ChessManager does not model
  -- as columns (e.g. the external URL, clock settings echoed back by the
  -- provider, the last sync attempt). Never credentials or tokens.
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- An external identity is meaningless unless the link actually reached the
  -- provider, and a linked record without one would be unusable.
  constraint online_tournament_integrations_linked_needs_external_id
    check (status <> 'linked' or external_tournament_id is not null),
  constraint online_tournament_integrations_metadata_is_object
    check (jsonb_typeof(metadata) = 'object')
);

-- One ChessManager tournament cannot accidentally hold two live integrations.
-- Abandoned ('detached') rows stay as history and are excluded, so a tournament
-- can be re-linked later without deleting the audit trail.
create unique index if not exists online_tournament_integrations_active_tournament_key
  on public.online_tournament_integrations (tournament_id)
  where status <> 'detached';

-- The same external tournament cannot be claimed by two ChessManager
-- tournaments at once. Also the idempotency key later phases need on retry.
create unique index if not exists online_tournament_integrations_active_external_key
  on public.online_tournament_integrations (provider, external_tournament_id)
  where external_tournament_id is not null and status <> 'detached';

create index if not exists online_tournament_integrations_tournament_idx
  on public.online_tournament_integrations (tournament_id);

drop trigger if exists trg_online_tournament_integrations_updated_at
  on public.online_tournament_integrations;
create trigger trg_online_tournament_integrations_updated_at
  before update on public.online_tournament_integrations
  for each row execute function public.set_updated_at();

------------------------------------------------------------------------------
-- 4. Security
------------------------------------------------------------------------------
-- Authorization reuses the existing tournament model verbatim:
--   * read  -> public.can_read_tournament()  (organization member, app admin,
--              or a public tournament)
--   * write -> public.can_write_tournament() (organization member / staff or
--              app admin) — the same helpers every other child table of
--              public.tournaments uses.
-- Players are not organization members of the running academy, so they get no
-- write path here at all. No anon grant is issued: the integration record is
-- organizer-facing data, and the public tournament pages do not read it.

grant select, insert, update, delete on public.online_tournament_integrations to authenticated;
grant all on public.online_tournament_integrations to service_role;

alter table public.online_tournament_integrations enable row level security;

drop policy if exists "oti_select" on public.online_tournament_integrations;
create policy "oti_select" on public.online_tournament_integrations
  for select to authenticated
  using (public.can_read_tournament(tournament_id));

drop policy if exists "oti_insert" on public.online_tournament_integrations;
create policy "oti_insert" on public.online_tournament_integrations
  for insert to authenticated
  with check (public.can_write_tournament(tournament_id));

drop policy if exists "oti_update" on public.online_tournament_integrations;
create policy "oti_update" on public.online_tournament_integrations
  for update to authenticated
  using (public.can_write_tournament(tournament_id))
  with check (public.can_write_tournament(tournament_id));

drop policy if exists "oti_delete" on public.online_tournament_integrations;
create policy "oti_delete" on public.online_tournament_integrations
  for delete to authenticated
  using (public.can_write_tournament(tournament_id));

-- Down:
-- drop table public.online_tournament_integrations;
-- drop index if exists public.tournaments_mode_online_idx;
-- alter table public.tournaments drop column mode;
-- drop type public.online_integration_status;
-- drop type public.online_tournament_format;
-- drop type public.online_provider;
-- drop type public.tournament_mode;
