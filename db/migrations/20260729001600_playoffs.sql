-- Migration: 0016 - Playoff Engine (Phase 14)
-- Purpose: Optional playoff layered on top of a finished tournament to break
-- ties for first (or any other purpose). Fully additive: the Swiss engine,
-- standings derivation and reports are untouched. Playoff results NEVER feed
-- back into tournament standings or tiebreaks (ADR-0018).

create type public.playoff_type as enum (
  'single_elimination',
  'double_elimination',
  'round_robin',
  'armageddon'
);

create type public.playoff_status as enum ('draft', 'running', 'completed', 'cancelled');

create type public.playoff_purpose as enum ('champion', 'qualifier', 'placement', 'custom');

create type public.playoff_match_result as enum ('white_win', 'black_win', 'draw');

-- ---------------------------------------------------------------------------
-- playoffs: one optional playoff per tournament (per purpose)
-- ---------------------------------------------------------------------------
create table public.playoffs (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  name text not null default 'Playoff',
  type public.playoff_type not null default 'single_elimination',
  purpose public.playoff_purpose not null default 'champion',
  status public.playoff_status not null default 'draft',
  /** Bracket slot count: power of two >= player count (2, 4, 8). */
  bracket_size int not null check (bracket_size in (2, 4, 8)),
  num_rounds int not null check (num_rounds > 0),
  champion_player_id uuid references public.players(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (tournament_id, purpose)
);

create index playoffs_tournament_id_idx on public.playoffs(tournament_id);

grant select, insert, update, delete on public.playoffs to authenticated;
grant select on public.playoffs to anon;
grant all on public.playoffs to service_role;

alter table public.playoffs enable row level security;

create policy "playoffs_select_auth" on public.playoffs for select to authenticated
  using (public.can_read_tournament(tournament_id));
create policy "playoffs_select_anon" on public.playoffs for select to anon
  using (exists (select 1 from public.tournaments t where t.id = tournament_id and t.is_public));
create policy "playoffs_insert" on public.playoffs for insert to authenticated
  with check (public.can_write_tournament(tournament_id));
create policy "playoffs_update" on public.playoffs for update to authenticated
  using (public.can_write_tournament(tournament_id))
  with check (public.can_write_tournament(tournament_id));
create policy "playoffs_delete" on public.playoffs for delete to authenticated
  using (public.can_write_tournament(tournament_id));

create trigger playoffs_set_updated_at
  before update on public.playoffs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- playoff_players: seeded participants (subset of tournament players)
-- ---------------------------------------------------------------------------
create table public.playoff_players (
  id uuid primary key default gen_random_uuid(),
  playoff_id uuid not null references public.playoffs(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  seed int not null check (seed > 0),
  /** Score carried from the main tournament, for display only. */
  tournament_score numeric(5, 2),
  created_at timestamptz not null default now(),
  unique (playoff_id, player_id),
  unique (playoff_id, seed)
);

create index playoff_players_playoff_id_idx on public.playoff_players(playoff_id);
create index playoff_players_player_id_idx on public.playoff_players(player_id);

grant select, insert, update, delete on public.playoff_players to authenticated;
grant select on public.playoff_players to anon;
grant all on public.playoff_players to service_role;

alter table public.playoff_players enable row level security;

create policy "playoff_players_select_auth" on public.playoff_players for select to authenticated
  using (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_read_tournament(p.tournament_id)));
create policy "playoff_players_select_anon" on public.playoff_players for select to anon
  using (exists (
    select 1 from public.playoffs p
    join public.tournaments t on t.id = p.tournament_id
    where p.id = playoff_id and t.is_public
  ));
create policy "playoff_players_insert" on public.playoff_players for insert to authenticated
  with check (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_write_tournament(p.tournament_id)));
create policy "playoff_players_update" on public.playoff_players for update to authenticated
  using (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_write_tournament(p.tournament_id)))
  with check (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_write_tournament(p.tournament_id)));
create policy "playoff_players_delete" on public.playoff_players for delete to authenticated
  using (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_write_tournament(p.tournament_id)));

-- ---------------------------------------------------------------------------
-- playoff_rounds: bracket levels (quarterfinal, semifinal, final, …)
-- ---------------------------------------------------------------------------
create table public.playoff_rounds (
  id uuid primary key default gen_random_uuid(),
  playoff_id uuid not null references public.playoffs(id) on delete cascade,
  round_number int not null check (round_number > 0),
  label text not null,
  status public.round_status not null default 'pending',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (playoff_id, round_number)
);

create index playoff_rounds_playoff_id_idx on public.playoff_rounds(playoff_id);

grant select, insert, update, delete on public.playoff_rounds to authenticated;
grant select on public.playoff_rounds to anon;
grant all on public.playoff_rounds to service_role;

alter table public.playoff_rounds enable row level security;

create policy "playoff_rounds_select_auth" on public.playoff_rounds for select to authenticated
  using (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_read_tournament(p.tournament_id)));
create policy "playoff_rounds_select_anon" on public.playoff_rounds for select to anon
  using (exists (
    select 1 from public.playoffs p
    join public.tournaments t on t.id = p.tournament_id
    where p.id = playoff_id and t.is_public
  ));
create policy "playoff_rounds_insert" on public.playoff_rounds for insert to authenticated
  with check (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_write_tournament(p.tournament_id)));
create policy "playoff_rounds_update" on public.playoff_rounds for update to authenticated
  using (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_write_tournament(p.tournament_id)))
  with check (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_write_tournament(p.tournament_id)));
create policy "playoff_rounds_delete" on public.playoff_rounds for delete to authenticated
  using (exists (select 1 from public.playoffs p where p.id = playoff_id and public.can_write_tournament(p.tournament_id)));

-- ---------------------------------------------------------------------------
-- playoff_matches: one game slot in the bracket
-- ---------------------------------------------------------------------------
create table public.playoff_matches (
  id uuid primary key default gen_random_uuid(),
  playoff_round_id uuid not null references public.playoff_rounds(id) on delete cascade,
  board_number int not null check (board_number > 0),
  white_player_id uuid references public.players(id) on delete set null,
  black_player_id uuid references public.players(id) on delete set null,
  result public.playoff_match_result,
  winner_player_id uuid references public.players(id) on delete set null,
  /** Auto-advance target; null for the final. */
  next_match_id uuid references public.playoff_matches(id) on delete set null,
  next_slot text check (next_slot in ('white', 'black')),
  /** Round-1 slot where the opposing seed does not exist. */
  is_bye boolean not null default false,
  /** Incremented when a drawn match is replayed (tiebreak game). */
  replay_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (playoff_round_id, board_number),
  check (white_player_id is null or black_player_id is null or white_player_id <> black_player_id)
);

create index playoff_matches_round_id_idx on public.playoff_matches(playoff_round_id);
create index playoff_matches_next_match_id_idx on public.playoff_matches(next_match_id);
create index playoff_matches_white_player_id_idx on public.playoff_matches(white_player_id);
create index playoff_matches_black_player_id_idx on public.playoff_matches(black_player_id);

grant select, insert, update, delete on public.playoff_matches to authenticated;
grant select on public.playoff_matches to anon;
grant all on public.playoff_matches to service_role;

alter table public.playoff_matches enable row level security;

create policy "playoff_matches_select_auth" on public.playoff_matches for select to authenticated
  using (exists (
    select 1 from public.playoff_rounds r
    join public.playoffs p on p.id = r.playoff_id
    where r.id = playoff_round_id and public.can_read_tournament(p.tournament_id)
  ));
create policy "playoff_matches_select_anon" on public.playoff_matches for select to anon
  using (exists (
    select 1 from public.playoff_rounds r
    join public.playoffs p on p.id = r.playoff_id
    join public.tournaments t on t.id = p.tournament_id
    where r.id = playoff_round_id and t.is_public
  ));
create policy "playoff_matches_insert" on public.playoff_matches for insert to authenticated
  with check (exists (
    select 1 from public.playoff_rounds r
    join public.playoffs p on p.id = r.playoff_id
    where r.id = playoff_round_id and public.can_write_tournament(p.tournament_id)
  ));
create policy "playoff_matches_update" on public.playoff_matches for update to authenticated
  using (exists (
    select 1 from public.playoff_rounds r
    join public.playoffs p on p.id = r.playoff_id
    where r.id = playoff_round_id and public.can_write_tournament(p.tournament_id)
  ))
  with check (exists (
    select 1 from public.playoff_rounds r
    join public.playoffs p on p.id = r.playoff_id
    where r.id = playoff_round_id and public.can_write_tournament(p.tournament_id)
  ));
create policy "playoff_matches_delete" on public.playoff_matches for delete to authenticated
  using (exists (
    select 1 from public.playoff_rounds r
    join public.playoffs p on p.id = r.playoff_id
    where r.id = playoff_round_id and public.can_write_tournament(p.tournament_id)
  ));

create trigger playoff_matches_set_updated_at
  before update on public.playoff_matches
  for each row execute function public.set_updated_at();

-- Rollback
-- drop table public.playoff_matches;
-- drop table public.playoff_rounds;
-- drop table public.playoff_players;
-- drop table public.playoffs;
-- drop type public.playoff_match_result;
-- drop type public.playoff_purpose;
-- drop type public.playoff_status;
-- drop type public.playoff_type;
