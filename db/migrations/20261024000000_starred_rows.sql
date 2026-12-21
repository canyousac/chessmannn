-- Per-user starred (pinned) rows on the Tournaments list. Stars sync across
-- the signed-in user's devices; they are a display preference only and never
-- change list queries, permissions or the underlying events/tournaments.
create table public.starred_rows (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('event', 'tournament')),
  target_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, target_id)
);
grant select, insert, delete on public.starred_rows to authenticated;
grant all on public.starred_rows to service_role;
alter table public.starred_rows enable row level security;

-- Each user reads, pins and unpins only their own rows.
create policy starred_rows_own on public.starred_rows for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
