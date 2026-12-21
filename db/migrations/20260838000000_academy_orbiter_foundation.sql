-- Migration: 0059 - Academy Admin + Orbiter authorization foundation
-- Purpose: Academy membership status, orbiter tournament assignments, per
-- assignment permissions, and SECURITY DEFINER helpers so authorization is
-- enforced at the data layer (not just in the UI).
-- Academy == public.organizations (org_kind 'academy'); membership reuses
-- public.organization_members instead of a duplicate academy_members table.
-- Reversible: yes (see Down).

------------------------------------------------------------------------------
-- 1. Academy membership: status + updated_at
------------------------------------------------------------------------------

alter table public.organization_members
  add column if not exists status public.member_status not null default 'active',
  add column if not exists updated_at timestamptz not null default now();

create index if not exists organization_members_org_role_idx
  on public.organization_members(organization_id, role);

drop trigger if exists organization_members_set_updated_at on public.organization_members;
create trigger organization_members_set_updated_at
  before update on public.organization_members
  for each row execute function public.set_updated_at();

-- Membership must be ACTIVE to count, and ORBITER is never an academy member:
-- orbiters reach data only through explicit tournament assignments.
create or replace function public.is_org_member(_org_id uuid, _min_role public.org_role default 'member')
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = _org_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and case _min_role
        when 'member' then m.role in ('member','admin','owner')
        when 'admin'  then m.role in ('admin','owner')
        when 'owner'  then m.role = 'owner'
        when 'orbiter' then m.role = 'orbiter'
      end
  );
$$;

-- Caller's role in an academy (null when not a member at all).
create or replace function public.academy_role(_org_id uuid)
returns public.org_role language sql stable security definer set search_path = public as $$
  select m.role from public.organization_members m
  where m.organization_id = _org_id
    and m.user_id = auth.uid()
    and m.status = 'active'
  limit 1;
$$;

------------------------------------------------------------------------------
-- 2. Orbiter tournament assignments
------------------------------------------------------------------------------

create table if not exists public.orbiter_tournament_access (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status public.orbiter_access_status not null default 'active',
  expires_at timestamptz,
  granted_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tournament_id, user_id)
);

create index if not exists orbiter_access_user_idx on public.orbiter_tournament_access(user_id);
create index if not exists orbiter_access_org_idx on public.orbiter_tournament_access(organization_id);
create index if not exists orbiter_access_tournament_idx
  on public.orbiter_tournament_access(tournament_id);

grant select, insert, update, delete on public.orbiter_tournament_access to authenticated;
grant all on public.orbiter_tournament_access to service_role;

alter table public.orbiter_tournament_access enable row level security;

drop trigger if exists orbiter_access_set_updated_at on public.orbiter_tournament_access;
create trigger orbiter_access_set_updated_at
  before update on public.orbiter_tournament_access
  for each row execute function public.set_updated_at();

-- Assignment must belong to the tournament's academy.
create or replace function public.orbiter_access_org_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare _org uuid;
begin
  select organization_id into _org from public.tournaments where id = new.tournament_id;
  if _org is null then
    raise exception 'orbiter access: unknown tournament %', new.tournament_id;
  end if;
  if new.organization_id is distinct from _org then
    raise exception 'orbiter access: tournament belongs to another academy';
  end if;
  return new;
end;
$$;

drop trigger if exists orbiter_access_org_guard_trg on public.orbiter_tournament_access;
create trigger orbiter_access_org_guard_trg
  before insert or update on public.orbiter_tournament_access
  for each row execute function public.orbiter_access_org_guard();

------------------------------------------------------------------------------
-- 3. Per-assignment permissions (separate concept from the assignment)
------------------------------------------------------------------------------

create table if not exists public.orbiter_permissions (
  id uuid primary key default gen_random_uuid(),
  access_id uuid not null references public.orbiter_tournament_access(id) on delete cascade,
  permission public.orbiter_permission not null,
  created_at timestamptz not null default now(),
  unique (access_id, permission)
);

create index if not exists orbiter_permissions_access_idx on public.orbiter_permissions(access_id);

grant select, insert, update, delete on public.orbiter_permissions to authenticated;
grant all on public.orbiter_permissions to service_role;

alter table public.orbiter_permissions enable row level security;

------------------------------------------------------------------------------
-- 4. Authorization helpers
------------------------------------------------------------------------------

-- Live == status 'active' AND not past expiry. Expired/revoked rows are kept
-- for history; they simply stop granting access.
create or replace function public.orbiter_access_is_live(
  _status public.orbiter_access_status,
  _expires_at timestamptz
) returns boolean language sql immutable set search_path = public as $$
  select _status = 'active' and (_expires_at is null or _expires_at > now());
$$;

create or replace function public.orbiter_has_tournament_access(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.orbiter_tournament_access a
    where a.tournament_id = _tournament_id
      and a.user_id = auth.uid()
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

create or replace function public.orbiter_has_permission(
  _tournament_id uuid,
  _permission public.orbiter_permission
) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.orbiter_tournament_access a
    join public.orbiter_permissions p on p.access_id = a.id
    where a.tournament_id = _tournament_id
      and a.user_id = auth.uid()
      and p.permission = _permission
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

-- Existing helpers extended: academy staff OR a live orbiter assignment.
-- Fine-grained permission checks happen in the server functions.
create or replace function public.can_read_tournament(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = _tournament_id
      and (t.is_public
        or public.is_org_member(t.organization_id, 'member')
        or public.has_role(auth.uid(), 'admin')
        or public.orbiter_has_tournament_access(t.id))
  );
$$;

create or replace function public.can_write_tournament(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = _tournament_id
      and (public.is_org_member(t.organization_id, 'member')
        or public.has_role(auth.uid(), 'admin')
        or public.orbiter_has_tournament_access(t.id))
  );
$$;

-- Orbiters must still be able to SELECT their assigned tournament row.
drop policy if exists "tournaments_select_orbiter" on public.tournaments;
create policy "tournaments_select_orbiter" on public.tournaments for select to authenticated
  using (public.orbiter_has_tournament_access(id));

------------------------------------------------------------------------------
-- 5. RLS: academy admins manage, orbiters read only their own grants
------------------------------------------------------------------------------

drop policy if exists "orbiter_access_select" on public.orbiter_tournament_access;
create policy "orbiter_access_select" on public.orbiter_tournament_access for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_org_member(organization_id, 'admin')
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "orbiter_access_insert" on public.orbiter_tournament_access;
create policy "orbiter_access_insert" on public.orbiter_tournament_access for insert to authenticated
  with check (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

drop policy if exists "orbiter_access_update" on public.orbiter_tournament_access;
create policy "orbiter_access_update" on public.orbiter_tournament_access for update to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

-- Revocation is a status change; historical rows are never hard-deleted by
-- orbiters. Only academy admins may delete.
drop policy if exists "orbiter_access_delete" on public.orbiter_tournament_access;
create policy "orbiter_access_delete" on public.orbiter_tournament_access for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

drop policy if exists "orbiter_permissions_select" on public.orbiter_permissions;
create policy "orbiter_permissions_select" on public.orbiter_permissions for select to authenticated
  using (exists (
    select 1 from public.orbiter_tournament_access a
    where a.id = access_id
      and (a.user_id = auth.uid()
        or public.is_org_member(a.organization_id, 'admin')
        or public.has_role(auth.uid(), 'admin'))
  ));

drop policy if exists "orbiter_permissions_write" on public.orbiter_permissions;
create policy "orbiter_permissions_write" on public.orbiter_permissions for all to authenticated
  using (exists (
    select 1 from public.orbiter_tournament_access a
    where a.id = access_id
      and (public.is_org_member(a.organization_id, 'admin')
        or public.has_role(auth.uid(), 'admin'))
  ))
  with check (exists (
    select 1 from public.orbiter_tournament_access a
    where a.id = access_id
      and (public.is_org_member(a.organization_id, 'admin')
        or public.has_role(auth.uid(), 'admin'))
  ));

------------------------------------------------------------------------------
-- 6. Academy membership visibility for admins (in addition to existing policy)
------------------------------------------------------------------------------

drop policy if exists "org_members_select_admin" on public.organization_members;
create policy "org_members_select_admin" on public.organization_members for select to authenticated
  using (user_id = auth.uid() or public.is_org_member(organization_id, 'admin'));

-- Down:
-- drop policy "org_members_select_admin" on public.organization_members;
-- drop policy "orbiter_permissions_write" on public.orbiter_permissions;
-- drop policy "orbiter_permissions_select" on public.orbiter_permissions;
-- drop table public.orbiter_permissions;
-- drop policy "tournaments_select_orbiter" on public.tournaments;
-- drop table public.orbiter_tournament_access;
-- drop function public.orbiter_has_permission(uuid, public.orbiter_permission);
-- drop function public.orbiter_has_tournament_access(uuid);
-- drop function public.orbiter_access_is_live(public.orbiter_access_status, timestamptz);
-- drop function public.orbiter_access_org_guard();
-- drop function public.academy_role(uuid);
-- alter table public.organization_members drop column status, drop column updated_at;
