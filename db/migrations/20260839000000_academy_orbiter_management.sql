-- Migration: 0060 - Academy Orbiter management (invite + assignment RPCs)
-- Purpose: the write-side of Admin -> Staff & Orbiters. Adds:
--   1. profiles.email (so admins can identify staff by email without the
--      service-role key / Auth Admin API).
--   2. Pending orbiter invites, so an Admin can add an operator by email
--      BEFORE that person has signed up, reusing the existing Supabase
--      email/password sign-up (no second auth system, no password handling).
--   3. SECURITY DEFINER RPCs for every admin write, so authorization lives in
--      the database and a direct API call cannot bypass it.
-- Depends on: 20260837000000_orbiter_enums.sql,
--             20260838000000_academy_orbiter_foundation.sql
-- Reversible: yes (see Down).

------------------------------------------------------------------------------
-- 1. profiles.email mirror
------------------------------------------------------------------------------

alter table public.profiles add column if not exists email text;

create unique index if not exists profiles_email_key on public.profiles(lower(email));

update public.profiles p
   set email = u.email
  from auth.users u
 where u.id = p.id and p.email is distinct from u.email;

-- Keep the mirror fresh for new sign-ups (the existing /auth sign-up flow).
create or replace function public.sync_profile_from_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    nullif(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), '')
  )
  on conflict (id) do update
    set email = excluded.email,
        display_name = coalesce(public.profiles.display_name, excluded.display_name);
  return new;
end;
$$;

drop trigger if exists sync_profile_from_auth_user_trg on auth.users;
create trigger sync_profile_from_auth_user_trg
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function public.sync_profile_from_auth_user();

-- Academy admins may read the profiles of their own academy's members only.
drop policy if exists "profiles_select_academy_admin" on public.profiles;
create policy "profiles_select_academy_admin" on public.profiles for select to authenticated
  using (
    exists (
      select 1 from public.organization_members m
      where m.user_id = public.profiles.id
        and public.is_org_member(m.organization_id, 'admin')
    )
  );

------------------------------------------------------------------------------
-- 2. Pending orbiter invites
------------------------------------------------------------------------------

do $$ begin
  create type public.orbiter_invite_status as enum ('pending', 'accepted', 'revoked');
exception when duplicate_object then null; end $$;

create table if not exists public.academy_orbiter_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  display_name text,
  status public.orbiter_invite_status not null default 'pending',
  invited_by uuid references auth.users(id) on delete set null,
  accepted_user_id uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists academy_orbiter_invites_org_email_key
  on public.academy_orbiter_invites(organization_id, lower(email));
create index if not exists academy_orbiter_invites_email_idx
  on public.academy_orbiter_invites(lower(email));

-- Per-tournament access spec held until the invitee signs up. Mirrors
-- orbiter_tournament_access so permissions/expiry stay PER TOURNAMENT.
create table if not exists public.academy_orbiter_invite_assignments (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.academy_orbiter_invites(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  status public.orbiter_access_status not null default 'active',
  expires_at timestamptz,
  permissions public.orbiter_permission[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (invite_id, tournament_id)
);

grant select, insert, update, delete on public.academy_orbiter_invites to authenticated;
grant all on public.academy_orbiter_invites to service_role;
grant select, insert, update, delete on public.academy_orbiter_invite_assignments to authenticated;
grant all on public.academy_orbiter_invite_assignments to service_role;

alter table public.academy_orbiter_invites enable row level security;
alter table public.academy_orbiter_invite_assignments enable row level security;

drop trigger if exists academy_orbiter_invites_set_updated_at on public.academy_orbiter_invites;
create trigger academy_orbiter_invites_set_updated_at
  before update on public.academy_orbiter_invites
  for each row execute function public.set_updated_at();

drop trigger if exists academy_orbiter_invite_assignments_set_updated_at
  on public.academy_orbiter_invite_assignments;
create trigger academy_orbiter_invite_assignments_set_updated_at
  before update on public.academy_orbiter_invite_assignments
  for each row execute function public.set_updated_at();

-- Academy isolation: only admins of the owning academy can see/modify invites.
drop policy if exists "orbiter_invites_admin_all" on public.academy_orbiter_invites;
create policy "orbiter_invites_admin_all" on public.academy_orbiter_invites for all to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

drop policy if exists "orbiter_invite_assignments_admin_all"
  on public.academy_orbiter_invite_assignments;
create policy "orbiter_invite_assignments_admin_all"
  on public.academy_orbiter_invite_assignments for all to authenticated
  using (exists (
    select 1 from public.academy_orbiter_invites i
    where i.id = invite_id
      and (public.is_org_member(i.organization_id, 'admin') or public.has_role(auth.uid(), 'admin'))
  ))
  with check (exists (
    select 1 from public.academy_orbiter_invites i
    where i.id = invite_id
      and (public.is_org_member(i.organization_id, 'admin') or public.has_role(auth.uid(), 'admin'))
  ));

------------------------------------------------------------------------------
-- 3. Shared internals
------------------------------------------------------------------------------

-- Raises unless the caller is an active admin/owner of _org_id.
create or replace function public.assert_academy_admin(_org_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_org_member(_org_id, 'admin') or public.has_role(auth.uid(), 'admin')) then
    raise exception 'forbidden: academy admin access required' using errcode = '42501';
  end if;
end;
$$;

-- Every tournament in _assignments must belong to _org_id (academy isolation).
create or replace function public.assert_tournaments_in_academy(_org_id uuid, _tournament_ids uuid[])
returns void language plpgsql stable security definer set search_path = public as $$
declare _bad uuid;
begin
  select t_id into _bad
  from unnest(coalesce(_tournament_ids, '{}'::uuid[])) as t_id
  where not exists (
    select 1 from public.tournaments t where t.id = t_id and t.organization_id = _org_id
  )
  limit 1;
  if _bad is not null then
    raise exception 'forbidden: tournament % belongs to another academy', _bad
      using errcode = '42501';
  end if;
end;
$$;

-- Writes one orbiter_tournament_access row + its permission rows.
create or replace function public.apply_orbiter_assignment(
  _org_id uuid,
  _user_id uuid,
  _tournament_id uuid,
  _expires_at timestamptz,
  _permissions public.orbiter_permission[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare _access_id uuid;
begin
  insert into public.orbiter_tournament_access
    (organization_id, tournament_id, user_id, status, expires_at, granted_by, revoked_at)
  values (_org_id, _tournament_id, _user_id, 'active', _expires_at, auth.uid(), null)
  on conflict (tournament_id, user_id) do update
    set status = 'active',
        expires_at = excluded.expires_at,
        revoked_at = null,
        granted_by = excluded.granted_by
  returning id into _access_id;

  delete from public.orbiter_permissions where access_id = _access_id;
  insert into public.orbiter_permissions (access_id, permission)
  select _access_id, p from unnest(_permissions) as p
  on conflict (access_id, permission) do nothing;

  return _access_id;
end;
$$;

------------------------------------------------------------------------------
-- 4. Admin RPC: create/invite an orbiter with per-tournament access
------------------------------------------------------------------------------
-- _assignments: [{ "tournament_id": uuid, "expires_at": iso|null,
--                  "permissions": ["overview", ...] }]

create or replace function public.academy_invite_orbiter(
  _org_id uuid,
  _email text,
  _display_name text default null,
  _assignments jsonb default '[]'::jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _email_norm text := lower(trim(coalesce(_email, '')));
  _user_id uuid;
  _existing_role public.org_role;
  _invite_id uuid;
  _row jsonb;
  _ids uuid[];
begin
  perform public.assert_academy_admin(_org_id);
  if _email_norm = '' or _email_norm not like '%_@_%.__%' then
    raise exception 'invalid email address' using errcode = '22023';
  end if;

  select array_agg((a ->> 'tournament_id')::uuid)
    into _ids from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a;
  perform public.assert_tournaments_in_academy(_org_id, coalesce(_ids, '{}'::uuid[]));

  select id into _user_id from auth.users where lower(email) = _email_norm limit 1;

  if _user_id is not null then
    select role into _existing_role from public.organization_members
     where organization_id = _org_id and user_id = _user_id;

    -- Never demote an academy owner/admin/member into an orbiter here.
    if _existing_role is not null and _existing_role <> 'orbiter' then
      raise exception 'cannot convert academy % into an orbiter', _existing_role
        using errcode = '42501';
    end if;

    insert into public.organization_members (organization_id, user_id, role, status)
    values (_org_id, _user_id, 'orbiter', 'active')
    on conflict (organization_id, user_id) do update
      set role = 'orbiter', status = 'active';

    for _row in select a from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a loop
      perform public.apply_orbiter_assignment(
        _org_id,
        _user_id,
        (_row ->> 'tournament_id')::uuid,
        nullif(_row ->> 'expires_at', '')::timestamptz,
        (select coalesce(array_agg(p::public.orbiter_permission), '{}')
           from jsonb_array_elements_text(coalesce(_row -> 'permissions', '[]'::jsonb)) p)
      );
    end loop;

    return jsonb_build_object('state', 'active', 'user_id', _user_id);
  end if;

  -- No account yet: hold the grant as a pending invite. It materializes the
  -- moment the person signs up with this email (claim_academy_orbiter_invites).
  insert into public.academy_orbiter_invites
    (organization_id, email, display_name, status, invited_by)
  values (_org_id, _email_norm, nullif(trim(coalesce(_display_name, '')), ''), 'pending', auth.uid())
  on conflict (organization_id, lower(email)) do update
    set display_name = coalesce(excluded.display_name, academy_orbiter_invites.display_name),
        status = 'pending',
        accepted_user_id = null,
        accepted_at = null
  returning id into _invite_id;

  delete from public.academy_orbiter_invite_assignments where invite_id = _invite_id;
  insert into public.academy_orbiter_invite_assignments
    (invite_id, tournament_id, status, expires_at, permissions)
  select
    _invite_id,
    (a ->> 'tournament_id')::uuid,
    'active',
    nullif(a ->> 'expires_at', '')::timestamptz,
    (select coalesce(array_agg(p::public.orbiter_permission), '{}')
       from jsonb_array_elements_text(coalesce(a -> 'permissions', '[]'::jsonb)) p)
  from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a;

  return jsonb_build_object('state', 'pending', 'invite_id', _invite_id);
end;
$$;

------------------------------------------------------------------------------
-- 5. Admin RPC: replace an orbiter's assignment set (edit experience)
------------------------------------------------------------------------------
-- Removing a tournament REVOKES it (status change) instead of deleting, so
-- historical assignments stay auditable.

create or replace function public.academy_save_orbiter_access(
  _org_id uuid,
  _user_id uuid default null,
  _invite_id uuid default null,
  _assignments jsonb default '[]'::jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _row jsonb;
  _ids uuid[];
  _kept int := 0;
begin
  perform public.assert_academy_admin(_org_id);
  if (_user_id is null) = (_invite_id is null) then
    raise exception 'specify exactly one of _user_id / _invite_id' using errcode = '22023';
  end if;

  select array_agg((a ->> 'tournament_id')::uuid)
    into _ids from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a;
  _ids := coalesce(_ids, '{}'::uuid[]);
  perform public.assert_tournaments_in_academy(_org_id, _ids);

  if _user_id is not null then
    if public.academy_role_of(_org_id, _user_id) <> 'orbiter' then
      raise exception 'target user is not an orbiter of this academy' using errcode = '42501';
    end if;

    for _row in select a from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a loop
      perform public.apply_orbiter_assignment(
        _org_id,
        _user_id,
        (_row ->> 'tournament_id')::uuid,
        nullif(_row ->> 'expires_at', '')::timestamptz,
        (select coalesce(array_agg(p::public.orbiter_permission), '{}')
           from jsonb_array_elements_text(coalesce(_row -> 'permissions', '[]'::jsonb)) p)
      );
      _kept := _kept + 1;
    end loop;

    update public.orbiter_tournament_access
       set status = 'revoked', revoked_at = now()
     where organization_id = _org_id
       and user_id = _user_id
       and status <> 'revoked'
       and not (tournament_id = any (_ids));

    return jsonb_build_object('state', 'active', 'assignments', _kept);
  end if;

  if not exists (
    select 1 from public.academy_orbiter_invites
     where id = _invite_id and organization_id = _org_id
  ) then
    raise exception 'invite not found in this academy' using errcode = '42501';
  end if;

  for _row in select a from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a loop
    insert into public.academy_orbiter_invite_assignments
      (invite_id, tournament_id, status, expires_at, permissions)
    values (
      _invite_id,
      (_row ->> 'tournament_id')::uuid,
      'active',
      nullif(_row ->> 'expires_at', '')::timestamptz,
      (select coalesce(array_agg(p::public.orbiter_permission), '{}')
         from jsonb_array_elements_text(coalesce(_row -> 'permissions', '[]'::jsonb)) p)
    )
    on conflict (invite_id, tournament_id) do update
      set status = 'active',
          expires_at = excluded.expires_at,
          permissions = excluded.permissions;
    _kept := _kept + 1;
  end loop;

  update public.academy_orbiter_invite_assignments
     set status = 'revoked'
   where invite_id = _invite_id
     and status <> 'revoked'
     and not (tournament_id = any (_ids));

  return jsonb_build_object('state', 'pending', 'assignments', _kept);
end;
$$;

-- Role of an arbitrary user in an academy (admin-facing helper).
create or replace function public.academy_role_of(_org_id uuid, _user_id uuid)
returns public.org_role language sql stable security definer set search_path = public as $$
  select m.role from public.organization_members m
  where m.organization_id = _org_id and m.user_id = _user_id and m.status = 'active'
  limit 1;
$$;

------------------------------------------------------------------------------
-- 6. Admin RPC: revoke / restore a single assignment
------------------------------------------------------------------------------

create or replace function public.academy_set_orbiter_access_status(
  _org_id uuid,
  _access_id uuid,
  _action text,
  _expires_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare _current public.orbiter_tournament_access;
begin
  perform public.assert_academy_admin(_org_id);
  select * into _current from public.orbiter_tournament_access
   where id = _access_id and organization_id = _org_id;
  if _current.id is null then
    raise exception 'assignment not found in this academy' using errcode = '42501';
  end if;

  if _action = 'revoke' then
    update public.orbiter_tournament_access
       set status = 'revoked', revoked_at = now()
     where id = _access_id;
    return jsonb_build_object('status', 'revoked');
  end if;

  if _action <> 'restore' then
    raise exception 'unknown action %', _action using errcode = '22023';
  end if;

  -- Never silently restore an assignment whose expiry already passed.
  if _expires_at is null and (_current.expires_at is null or _current.expires_at <= now()) then
    if _current.expires_at is not null then
      raise exception 'a new expiry is required to restore an expired assignment'
        using errcode = '22023';
    end if;
  end if;
  if _expires_at is not null and _expires_at <= now() then
    raise exception 'expiry must be in the future' using errcode = '22023';
  end if;

  update public.orbiter_tournament_access
     set status = 'active',
         revoked_at = null,
         expires_at = coalesce(_expires_at, expires_at)
   where id = _access_id;
  return jsonb_build_object('status', 'active');
end;
$$;

------------------------------------------------------------------------------
-- 7. Invite claim on sign-in (reuses the existing sign-up flow)
------------------------------------------------------------------------------

create or replace function public.claim_academy_orbiter_invites()
returns integer language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid();
  _email text;
  _invite record;
  _assignment record;
  _claimed int := 0;
begin
  if _uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select lower(email) into _email from auth.users where id = _uid;
  if _email is null then return 0; end if;

  for _invite in
    select * from public.academy_orbiter_invites
     where status = 'pending' and lower(email) = _email
  loop
    insert into public.organization_members (organization_id, user_id, role, status)
    values (_invite.organization_id, _uid, 'orbiter', 'active')
    on conflict (organization_id, user_id) do nothing;

    for _assignment in
      select * from public.academy_orbiter_invite_assignments
       where invite_id = _invite.id and status = 'active'
    loop
      insert into public.orbiter_tournament_access
        (organization_id, tournament_id, user_id, status, expires_at, granted_by)
      values (_invite.organization_id, _assignment.tournament_id, _uid, 'active',
              _assignment.expires_at, _invite.invited_by)
      on conflict (tournament_id, user_id) do update
        set status = 'active', expires_at = excluded.expires_at, revoked_at = null;

      insert into public.orbiter_permissions (access_id, permission)
      select a.id, p
        from public.orbiter_tournament_access a,
             unnest(_assignment.permissions) p
       where a.tournament_id = _assignment.tournament_id and a.user_id = _uid
      on conflict (access_id, permission) do nothing;
    end loop;

    update public.academy_orbiter_invites
       set status = 'accepted', accepted_user_id = _uid, accepted_at = now()
     where id = _invite.id;
    _claimed := _claimed + 1;
  end loop;

  return _claimed;
end;
$$;

------------------------------------------------------------------------------
-- 8. Function grants (admin RPCs are guarded internally)
------------------------------------------------------------------------------

revoke all on function public.academy_invite_orbiter(uuid, text, text, jsonb) from public;
revoke all on function public.academy_save_orbiter_access(uuid, uuid, uuid, jsonb) from public;
revoke all on function public.academy_set_orbiter_access_status(uuid, uuid, text, timestamptz) from public;
revoke all on function public.claim_academy_orbiter_invites() from public;
revoke all on function public.apply_orbiter_assignment(uuid, uuid, uuid, timestamptz, public.orbiter_permission[]) from public;

grant execute on function public.academy_invite_orbiter(uuid, text, text, jsonb) to authenticated;
grant execute on function public.academy_save_orbiter_access(uuid, uuid, uuid, jsonb) to authenticated;
grant execute on function public.academy_set_orbiter_access_status(uuid, uuid, text, timestamptz) to authenticated;
grant execute on function public.claim_academy_orbiter_invites() to authenticated;
grant execute on function public.academy_role_of(uuid, uuid) to authenticated;

-- Down:
-- drop function public.claim_academy_orbiter_invites();
-- drop function public.academy_set_orbiter_access_status(uuid, uuid, text, timestamptz);
-- drop function public.academy_save_orbiter_access(uuid, uuid, uuid, jsonb);
-- drop function public.academy_invite_orbiter(uuid, text, text, jsonb);
-- drop function public.apply_orbiter_assignment(uuid, uuid, uuid, timestamptz, public.orbiter_permission[]);
-- drop function public.academy_role_of(uuid, uuid);
-- drop function public.assert_tournaments_in_academy(uuid, uuid[]);
-- drop function public.assert_academy_admin(uuid);
-- drop table public.academy_orbiter_invite_assignments;
-- drop table public.academy_orbiter_invites;
-- drop type public.orbiter_invite_status;
-- drop trigger sync_profile_from_auth_user_trg on auth.users;
-- drop function public.sync_profile_from_auth_user();
-- alter table public.profiles drop column email;
