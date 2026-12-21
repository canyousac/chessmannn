-- Per-user manual order of top-level rows on the Tournaments list. Like
-- starred_rows this is a display preference only: it syncs across the user's
-- devices and never changes list queries, permissions or the rows themselves.
create table public.row_positions (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('event', 'tournament')),
  target_id uuid not null,
  position integer not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, target_id)
);
grant select, insert, update, delete on public.row_positions to authenticated;
grant all on public.row_positions to service_role;
alter table public.row_positions enable row level security;

create policy row_positions_own on public.row_positions for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
