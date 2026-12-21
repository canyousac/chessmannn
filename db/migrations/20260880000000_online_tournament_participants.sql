-- Online Tournaments, Phase 5 — lobby participation records.
--
-- One row per (ChessManager tournament, ChessManager account) holding what we
-- know about that player's participation in the EXTERNAL tournament. Lichess
-- stays authoritative: this table is a reconciled cache so the lobby can be
-- rendered without hammering the provider, never a second source of truth.
--
-- No credentials live here. The access token stays in
-- public.player_lichess_accounts (Phase 1), server-side only.

create table if not exists public.online_tournament_participants (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  -- profiles.id is auth.users.id: the signed-in account, never a roster row.
  profile_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'lichess' check (provider in ('lichess')),
  -- Copied from the integration at action time so history survives a relink.
  external_tournament_id text,
  external_format text not null default 'arena'
    check (external_format in ('arena', 'swiss')),
  state text not null default 'not_joined'
    check (state in ('not_joined', 'join_pending', 'joined', 'withdrawn', 'join_failed')),
  -- Short reason code only. Provider payloads are never stored.
  failure_reason text,
  -- Last time the state was confirmed against the provider.
  last_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tournament_id, profile_id)
);

create index if not exists online_tournament_participants_tournament_idx
  on public.online_tournament_participants (tournament_id);
create index if not exists online_tournament_participants_profile_idx
  on public.online_tournament_participants (profile_id);

grant select on public.online_tournament_participants to authenticated;
grant all on public.online_tournament_participants to service_role;

alter table public.online_tournament_participants enable row level security;

-- A player reads their own participation.
create policy "otp_select_own"
  on public.online_tournament_participants
  for select
  to authenticated
  using (profile_id = auth.uid());

-- An organizer reads the participation of a tournament they may already read,
-- so the readiness panel works without any service-role access in the browser.
create policy "otp_select_organizer"
  on public.online_tournament_participants
  for select
  to authenticated
  using (public.can_read_tournament(tournament_id));

-- Deliberately no insert/update/delete policy: every write happens server-side
-- with the service role, after Lichess has confirmed the action. A browser can
-- never declare itself joined.
