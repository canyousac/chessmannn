-- Migration: 0013 - player lists (reusable enrollment groups)
-- Purpose: Organization-scoped reusable collections of players used to speed up
-- tournament enrollment. Distinct from clubs (see ADR-0015): a club is a
-- real-world affiliation (1 player -> 0..1 club), a player list is an arbitrary
-- reusable selection (1 player -> N lists).

create table public.player_lists (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index player_lists_organization_id_idx on public.player_lists(organization_id);
create index player_lists_name_lower_idx on public.player_lists(lower(name));
create unique index player_lists_org_name_unique on public.player_lists(organization_id, lower(name));

grant select, insert, update, delete on public.player_lists to authenticated;
grant all on public.player_lists to service_role;

alter table public.player_lists enable row level security;

create policy "player_lists_select" on public.player_lists for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "player_lists_insert" on public.player_lists for insert to authenticated
  with check (
    (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
    and created_by = auth.uid()
  );
create policy "player_lists_update" on public.player_lists for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "player_lists_delete" on public.player_lists for delete to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));

create trigger trg_player_lists_updated_at
  before update on public.player_lists
  for each row execute function public.set_updated_at();

create table public.player_list_members (
  player_list_id uuid not null references public.player_lists(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (player_list_id, player_id)
);

create index player_list_members_player_id_idx on public.player_list_members(player_id);

grant select, insert, update, delete on public.player_list_members to authenticated;
grant all on public.player_list_members to service_role;

alter table public.player_list_members enable row level security;

-- Membership visibility/writes are derived from the parent list's organization.
create policy "player_list_members_select" on public.player_list_members for select to authenticated
  using (
    exists (
      select 1 from public.player_lists l
      where l.id = player_list_id
        and (public.is_org_member(l.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
    )
  );
create policy "player_list_members_insert" on public.player_list_members for insert to authenticated
  with check (
    exists (
      select 1 from public.player_lists l
      where l.id = player_list_id
        and (public.is_org_member(l.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
    )
    and exists (
      select 1 from public.players p
      join public.player_lists l2 on l2.id = player_list_id
      where p.id = player_id and p.organization_id = l2.organization_id
    )
  );
create policy "player_list_members_delete" on public.player_list_members for delete to authenticated
  using (
    exists (
      select 1 from public.player_lists l
      where l.id = player_list_id
        and (public.is_org_member(l.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
    )
  );

-- Down:
-- drop table public.player_list_members;
-- drop table public.player_lists;