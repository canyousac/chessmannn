-- Migration: 0004 - clubs and players
-- Purpose: Organization-scoped player catalog + optional clubs sub-grouping.

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  owner_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index clubs_organization_id_idx on public.clubs(organization_id);

grant select, insert, update, delete on public.clubs to authenticated;
grant all on public.clubs to service_role;

alter table public.clubs enable row level security;

create policy "clubs_select" on public.clubs for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "clubs_insert" on public.clubs for insert to authenticated
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "clubs_update" on public.clubs for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "clubs_delete" on public.clubs for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

create table public.players (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  rating int not null default 0,
  gender text,
  dob date,
  phone text,
  email text,
  federation text,
  club_id uuid references public.clubs(id) on delete set null,
  player_type public.player_type not null default 'generic',
  external_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index players_organization_id_idx on public.players(organization_id);
create index players_name_lower_idx on public.players(lower(name));
create index players_club_id_idx on public.players(club_id);

grant select, insert, update, delete on public.players to authenticated;
grant all on public.players to service_role;

alter table public.players enable row level security;

create policy "players_select" on public.players for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "players_insert" on public.players for insert to authenticated
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "players_update" on public.players for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "players_delete" on public.players for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

-- Down:
-- drop table public.players;
-- drop table public.clubs;
