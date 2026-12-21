-- Migration: 0003 - organizations and organization_members
-- Purpose: Tenant scope + org-role helper (owner > admin > member).

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind public.org_kind not null default 'club',
  owner_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index organizations_owner_id_idx on public.organizations(owner_id);

grant select, insert, update, delete on public.organizations to authenticated;
grant all on public.organizations to service_role;

alter table public.organizations enable row level security;

create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.org_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index organization_members_user_id_idx on public.organization_members(user_id);

grant select, insert, update, delete on public.organization_members to authenticated;
grant all on public.organization_members to service_role;

alter table public.organization_members enable row level security;

-- SECURITY DEFINER: caller has at least _min_role in _org_id?
create or replace function public.is_org_member(_org_id uuid, _min_role public.org_role default 'member')
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = _org_id
      and m.user_id = auth.uid()
      and case _min_role
        when 'member' then m.role in ('member','admin','owner')
        when 'admin'  then m.role in ('admin','owner')
        when 'owner'  then m.role = 'owner'
      end
  );
$$;

create policy "organizations_select_members" on public.organizations for select to authenticated
  using (public.is_org_member(id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "organizations_insert_self_owner" on public.organizations for insert to authenticated
  with check (owner_id = auth.uid());
create policy "organizations_update_admin" on public.organizations for update to authenticated
  using (public.is_org_member(id, 'admin') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(id, 'admin') or public.has_role(auth.uid(), 'admin'));
create policy "organizations_delete_owner" on public.organizations for delete to authenticated
  using (owner_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

create policy "org_members_select" on public.organization_members for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "org_members_insert" on public.organization_members for insert to authenticated
  with check (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));
create policy "org_members_update" on public.organization_members for update to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));
create policy "org_members_delete" on public.organization_members for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

-- Down:
-- drop function public.is_org_member(uuid, public.org_role);
-- drop table public.organization_members;
-- drop table public.organizations;
