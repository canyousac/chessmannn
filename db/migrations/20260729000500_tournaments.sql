-- Migration: 0005 - tournaments and tournament_players
-- Purpose: Tournament header + roster. Public tournaments allow narrow anon SELECT.

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete restrict,
  name text not null,
  slug text not null unique,
  num_rounds int not null check (num_rounds > 0),
  pairing_system public.pairing_system not null default 'dutch_swiss',
  tiebreak_order text[] not null default '{}',
  status public.tournament_status not null default 'draft',
  is_public boolean not null default false,
  current_round int not null default 0 check (current_round >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tournaments_organization_id_idx on public.tournaments(organization_id);
create index tournaments_status_idx on public.tournaments(status);
create index tournaments_is_public_idx on public.tournaments(is_public) where is_public;

grant select, insert, update, delete on public.tournaments to authenticated;
grant select on public.tournaments to anon;
grant all on public.tournaments to service_role;

alter table public.tournaments enable row level security;

create policy "tournaments_select_auth" on public.tournaments for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin') or is_public);
create policy "tournaments_select_anon" on public.tournaments for select to anon
  using (is_public);
create policy "tournaments_insert" on public.tournaments for insert to authenticated
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "tournaments_update" on public.tournaments for update to authenticated
  using (public.is_org_member(organization_id, 'admin') or owner_id = auth.uid() or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'admin') or owner_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy "tournaments_delete" on public.tournaments for delete to authenticated
  using (owner_id = auth.uid() or public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

-- Cross-table read/write helpers used by child tables' policies.
create or replace function public.can_read_tournament(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = _tournament_id
      and (t.is_public
        or public.is_org_member(t.organization_id, 'member')
        or public.has_role(auth.uid(), 'admin'))
  );
$$;

create or replace function public.can_write_tournament(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = _tournament_id
      and (public.is_org_member(t.organization_id, 'member')
        or public.has_role(auth.uid(), 'admin'))
  );
$$;

create table public.tournament_players (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  seed int,
  is_active boolean not null default true,
  withdrawn_round int,
  has_received_bye boolean not null default false,
  num_black_games int not null default 0,
  created_at timestamptz not null default now(),
  unique (tournament_id, player_id)
);

create index tournament_players_tournament_id_idx on public.tournament_players(tournament_id);
create index tournament_players_player_id_idx on public.tournament_players(player_id);

grant select, insert, update, delete on public.tournament_players to authenticated;
grant select on public.tournament_players to anon;
grant all on public.tournament_players to service_role;

alter table public.tournament_players enable row level security;

create policy "tp_select_auth" on public.tournament_players for select to authenticated
  using (public.can_read_tournament(tournament_id));
create policy "tp_select_anon" on public.tournament_players for select to anon
  using (exists (select 1 from public.tournaments t where t.id = tournament_id and t.is_public));
create policy "tp_insert" on public.tournament_players for insert to authenticated
  with check (public.can_write_tournament(tournament_id));
create policy "tp_update" on public.tournament_players for update to authenticated
  using (public.can_write_tournament(tournament_id))
  with check (public.can_write_tournament(tournament_id));
create policy "tp_delete" on public.tournament_players for delete to authenticated
  using (public.can_write_tournament(tournament_id));

-- Down:
-- drop table public.tournament_players;
-- drop function public.can_write_tournament(uuid);
-- drop function public.can_read_tournament(uuid);
-- drop table public.tournaments;
