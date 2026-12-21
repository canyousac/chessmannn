-- Migration: 0006 - rounds, pairings, results
-- Purpose: Round lifecycle and raw match facts. Standings are derived, never stored.

create table public.rounds (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  round_number int not null check (round_number > 0),
  status public.round_status not null default 'pending',
  bye_player_id uuid references public.players(id) on delete set null,
  published_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tournament_id, round_number)
);

create index rounds_tournament_id_idx on public.rounds(tournament_id);

grant select, insert, update, delete on public.rounds to authenticated;
grant select on public.rounds to anon;
grant all on public.rounds to service_role;

alter table public.rounds enable row level security;

create policy "rounds_select_auth" on public.rounds for select to authenticated
  using (public.can_read_tournament(tournament_id));
create policy "rounds_select_anon" on public.rounds for select to anon
  using (exists (select 1 from public.tournaments t where t.id = tournament_id and t.is_public));
create policy "rounds_insert" on public.rounds for insert to authenticated
  with check (public.can_write_tournament(tournament_id));
create policy "rounds_update" on public.rounds for update to authenticated
  using (public.can_write_tournament(tournament_id))
  with check (public.can_write_tournament(tournament_id));
create policy "rounds_delete" on public.rounds for delete to authenticated
  using (public.can_write_tournament(tournament_id));

create table public.pairings (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds(id) on delete cascade,
  board_number int not null check (board_number > 0),
  white_player_id uuid references public.players(id) on delete restrict,
  black_player_id uuid references public.players(id) on delete restrict,
  is_manual boolean not null default false,
  is_bye boolean not null default false,
  created_at timestamptz not null default now(),
  unique (round_id, board_number),
  check (
    (is_bye and black_player_id is null and white_player_id is not null)
    or (not is_bye and white_player_id is not null and black_player_id is not null and white_player_id <> black_player_id)
  )
);

create index pairings_round_id_idx on public.pairings(round_id);
create index pairings_white_player_id_idx on public.pairings(white_player_id);
create index pairings_black_player_id_idx on public.pairings(black_player_id);

grant select, insert, update, delete on public.pairings to authenticated;
grant select on public.pairings to anon;
grant all on public.pairings to service_role;

alter table public.pairings enable row level security;

create policy "pairings_select_auth" on public.pairings for select to authenticated
  using (exists (select 1 from public.rounds r where r.id = round_id and public.can_read_tournament(r.tournament_id)));
create policy "pairings_select_anon" on public.pairings for select to anon
  using (exists (
    select 1 from public.rounds r
    join public.tournaments t on t.id = r.tournament_id
    where r.id = round_id and t.is_public
  ));
create policy "pairings_insert" on public.pairings for insert to authenticated
  with check (exists (select 1 from public.rounds r where r.id = round_id and public.can_write_tournament(r.tournament_id)));
create policy "pairings_update" on public.pairings for update to authenticated
  using (exists (select 1 from public.rounds r where r.id = round_id and public.can_write_tournament(r.tournament_id)))
  with check (exists (select 1 from public.rounds r where r.id = round_id and public.can_write_tournament(r.tournament_id)));
create policy "pairings_delete" on public.pairings for delete to authenticated
  using (exists (select 1 from public.rounds r where r.id = round_id and public.can_write_tournament(r.tournament_id)));

create table public.results (
  id uuid primary key default gen_random_uuid(),
  pairing_id uuid not null unique references public.pairings(id) on delete cascade,
  white_score numeric(2,1) not null check (white_score in (0, 0.5, 1)),
  result_code public.result_code not null,
  recorded_by uuid references auth.users(id) on delete set null,
  recorded_at timestamptz not null default now()
);

create index results_pairing_id_idx on public.results(pairing_id);

grant select, insert, update, delete on public.results to authenticated;
grant select on public.results to anon;
grant all on public.results to service_role;

alter table public.results enable row level security;

create policy "results_select_auth" on public.results for select to authenticated
  using (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    where p.id = pairing_id and public.can_read_tournament(r.tournament_id)
  ));
create policy "results_select_anon" on public.results for select to anon
  using (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    join public.tournaments t on t.id = r.tournament_id
    where p.id = pairing_id and t.is_public
  ));
create policy "results_insert" on public.results for insert to authenticated
  with check (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    where p.id = pairing_id and public.can_write_tournament(r.tournament_id)
  ));
create policy "results_update" on public.results for update to authenticated
  using (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    where p.id = pairing_id and public.can_write_tournament(r.tournament_id)
  ))
  with check (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    where p.id = pairing_id and public.can_write_tournament(r.tournament_id)
  ));
create policy "results_delete" on public.results for delete to authenticated
  using (exists (
    select 1 from public.pairings p
    join public.rounds r on r.id = p.round_id
    where p.id = pairing_id and public.can_write_tournament(r.tournament_id)
  ));

-- Down:
-- drop table public.results;
-- drop table public.pairings;
-- drop table public.rounds;
