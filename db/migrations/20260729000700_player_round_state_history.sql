-- Migration: 0007 - player_round_state and history_log
-- Purpose: Raw per-round facts feeding derived standings; append-only audit log.

create table public.player_round_state (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  round_number int not null check (round_number > 0),
  color char(1) check (color in ('W','B') or color is null),
  opponent_id uuid references public.players(id) on delete set null,
  result numeric(2,1) check (result in (0, 0.5, 1) or result is null),
  floated boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tournament_id, player_id, round_number)
);

create index player_round_state_tournament_round_idx on public.player_round_state(tournament_id, round_number);
create index player_round_state_tournament_player_idx on public.player_round_state(tournament_id, player_id);

grant select, insert, update, delete on public.player_round_state to authenticated;
grant select on public.player_round_state to anon;
grant all on public.player_round_state to service_role;

alter table public.player_round_state enable row level security;

create policy "prs_select_auth" on public.player_round_state for select to authenticated
  using (public.can_read_tournament(tournament_id));
create policy "prs_select_anon" on public.player_round_state for select to anon
  using (exists (select 1 from public.tournaments t where t.id = tournament_id and t.is_public));
create policy "prs_insert" on public.player_round_state for insert to authenticated
  with check (public.can_write_tournament(tournament_id));
create policy "prs_update" on public.player_round_state for update to authenticated
  using (public.can_write_tournament(tournament_id))
  with check (public.can_write_tournament(tournament_id));
create policy "prs_delete" on public.player_round_state for delete to authenticated
  using (public.can_write_tournament(tournament_id));

-- history_log: append-only; only service_role writes.
create table public.history_log (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index history_log_tournament_created_idx on public.history_log(tournament_id, created_at desc);

grant select on public.history_log to authenticated;
grant all on public.history_log to service_role;

alter table public.history_log enable row level security;

create policy "history_log_select" on public.history_log for select to authenticated
  using (public.can_read_tournament(tournament_id));

-- Down:
-- drop table public.history_log;
-- drop table public.player_round_state;
