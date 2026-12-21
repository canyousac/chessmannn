-- Migration: 0062 - Academy audit log (Sprint 5)
-- Purpose: an academy-scoped, append-only administrative + operational audit
--   trail for the Orbiter access lifecycle.
--
--   The project already has `history_log` (20260729000700 / 20260729001100),
--   but that log is TOURNAMENT-scoped and gated by can_write_tournament(); it
--   cannot express academy administration (invites, memberships, permission
--   grants) and it is not readable per academy. This migration therefore adds
--   ONE new academy-scoped log and reuses the existing writer PATTERN: the
--   table grants no INSERT to `authenticated`, and every write goes through a
--   SECURITY DEFINER function that derives the actor from auth.uid().
--
--   The existing orbiter RPCs from 20260839000000 are re-created here so that
--   each logical admin operation emits exactly one meaningful event with
--   before/after metadata (no "orbiter updated" placeholders). No business
--   logic is changed: only audit statements are added.
--
-- Depends on: 20260837000000_orbiter_enums.sql,
--             20260838000000_academy_orbiter_foundation.sql,
--             20260839000000_academy_orbiter_management.sql,
--             20260840000000_orbiter_operation_authorization.sql
-- Reversible: yes (see Down).

------------------------------------------------------------------------------
-- 1. Audit table
------------------------------------------------------------------------------

create table if not exists public.academy_audit_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role public.org_role,
  action text not null,
  target_user_id uuid references auth.users(id) on delete set null,
  target_tournament_id uuid references public.tournaments(id) on delete set null,
  target_type text,
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Reads are academy-admin only (RLS below). Writes are RPC-only: no insert /
-- update / delete grant for `authenticated`, so a client cannot forge rows.
grant select on public.academy_audit_log to authenticated;
grant all on public.academy_audit_log to service_role;

alter table public.academy_audit_log enable row level security;

-- Academy isolation + admin-only visibility. Orbiters and members get nothing,
-- and an admin of academy B can never select academy A's rows.
drop policy if exists "academy_audit_log_select_admin" on public.academy_audit_log;
create policy "academy_audit_log_select_admin" on public.academy_audit_log
  for select to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

-- Indexes match the admin view's query patterns only (newest-first list, plus
-- the actor / tournament / action filters).
create index if not exists academy_audit_log_org_created_idx
  on public.academy_audit_log(organization_id, created_at desc);
create index if not exists academy_audit_log_org_actor_idx
  on public.academy_audit_log(organization_id, actor_user_id, created_at desc);
create index if not exists academy_audit_log_org_tournament_idx
  on public.academy_audit_log(organization_id, target_tournament_id, created_at desc);
create index if not exists academy_audit_log_org_action_idx
  on public.academy_audit_log(organization_id, action, created_at desc);

------------------------------------------------------------------------------
-- 2. Trusted writer
------------------------------------------------------------------------------
-- The actor is ALWAYS auth.uid(); callers cannot pass an actor. The caller must
-- be an active member of _org_id (any role) and a supplied tournament must
-- belong to that academy, so cross-academy rows cannot be written either.

create or replace function public.academy_record_audit_event(
  _org_id uuid,
  _action text,
  _target_user_id uuid default null,
  _target_tournament_id uuid default null,
  _target_type text default null,
  _target_id uuid default null,
  _metadata jsonb default '{}'::jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid();
  _role public.org_role;
  _id uuid;
begin
  if _uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if _org_id is null or coalesce(trim(_action), '') = '' then
    raise exception 'organization and action are required' using errcode = '22023';
  end if;

  select m.role into _role
    from public.organization_members m
   where m.organization_id = _org_id
     and m.user_id = _uid
     and m.status = 'active'
   limit 1;

  if _role is null and not public.has_role(_uid, 'admin') then
    raise exception 'forbidden: not a member of this academy' using errcode = '42501';
  end if;

  if _target_tournament_id is not null and not exists (
    select 1 from public.tournaments t
     where t.id = _target_tournament_id and t.organization_id = _org_id
  ) then
    raise exception 'forbidden: tournament belongs to another academy' using errcode = '42501';
  end if;

  insert into public.academy_audit_log
    (organization_id, actor_user_id, actor_role, action, target_user_id,
     target_tournament_id, target_type, target_id, metadata)
  values
    (_org_id, _uid, _role, trim(_action), _target_user_id,
     _target_tournament_id, _target_type, _target_id, coalesce(_metadata, '{}'::jsonb))
  returning id into _id;

  return _id;
end;
$$;

-- Resolves the academy of a tournament so operational audit writes never have
-- to trust an organization id coming from the client.
create or replace function public.academy_of_tournament(_tournament_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select t.organization_id from public.tournaments t where t.id = _tournament_id;
$$;

revoke all on function public.academy_record_audit_event(uuid, text, uuid, uuid, text, uuid, jsonb)
  from public;
revoke all on function public.academy_of_tournament(uuid) from public;
grant execute on function public.academy_record_audit_event(uuid, text, uuid, uuid, text, uuid, jsonb)
  to authenticated;
grant execute on function public.academy_of_tournament(uuid) to authenticated;

------------------------------------------------------------------------------
-- 3. Audited assignment writer
------------------------------------------------------------------------------
-- Same behaviour as 20260839000000 (upsert access row + replace permissions),
-- plus ONE audit event per logical change, with before/after detail:
--   orbiter_tournament_access_granted  (no previous row)
--   orbiter_access_restored            (previous row was revoked)
--   orbiter_permissions_updated        (permission set changed)
--   orbiter_expiry_changed             (expiry changed)

create or replace function public.apply_orbiter_assignment(
  _org_id uuid,
  _user_id uuid,
  _tournament_id uuid,
  _expires_at timestamptz,
  _permissions public.orbiter_permission[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  _access_id uuid;
  _before public.orbiter_tournament_access;
  _before_perms text[] := '{}';
  _after_perms text[];
begin
  select * into _before from public.orbiter_tournament_access
   where tournament_id = _tournament_id and user_id = _user_id;

  if _before.id is not null then
    select coalesce(array_agg(p.permission::text order by p.permission::text), '{}')
      into _before_perms
      from public.orbiter_permissions p where p.access_id = _before.id;
  end if;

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

  select coalesce(array_agg(p::text order by p::text), '{}')
    into _after_perms from unnest(coalesce(_permissions, '{}')) p;

  if _before.id is null then
    perform public.academy_record_audit_event(
      _org_id, 'orbiter_tournament_access_granted', _user_id, _tournament_id,
      'orbiter_tournament_access', _access_id,
      jsonb_build_object(
        'before', jsonb_build_object('status', null, 'permissions', '[]'::jsonb, 'expires_at', null),
        'after', jsonb_build_object(
          'status', 'active', 'permissions', to_jsonb(_after_perms), 'expires_at', _expires_at)
      ));
    return _access_id;
  end if;

  if _before.status <> 'active' then
    perform public.academy_record_audit_event(
      _org_id, 'orbiter_access_restored', _user_id, _tournament_id,
      'orbiter_tournament_access', _access_id,
      jsonb_build_object(
        'before', jsonb_build_object('status', _before.status, 'expires_at', _before.expires_at),
        'after', jsonb_build_object('status', 'active', 'expires_at', _expires_at)
      ));
  end if;

  if _before_perms is distinct from _after_perms then
    perform public.academy_record_audit_event(
      _org_id, 'orbiter_permissions_updated', _user_id, _tournament_id,
      'orbiter_tournament_access', _access_id,
      jsonb_build_object(
        'before', jsonb_build_object('permissions', to_jsonb(_before_perms)),
        'after', jsonb_build_object('permissions', to_jsonb(_after_perms)),
        'granted', to_jsonb(array(select p from unnest(_after_perms) p
                                   where not (p = any (_before_perms)))),
        'removed', to_jsonb(array(select p from unnest(_before_perms) p
                                   where not (p = any (_after_perms))))
      ));
  end if;

  if _before.expires_at is distinct from _expires_at then
    perform public.academy_record_audit_event(
      _org_id, 'orbiter_expiry_changed', _user_id, _tournament_id,
      'orbiter_tournament_access', _access_id,
      jsonb_build_object(
        'before', jsonb_build_object('expires_at', _before.expires_at),
        'after', jsonb_build_object('expires_at', _expires_at)
      ));
  end if;

  return _access_id;
end;
$$;

------------------------------------------------------------------------------
-- 4. Audited invite / membership creation
------------------------------------------------------------------------------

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
  _was_member boolean;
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
    _was_member := _existing_role is not null;

    insert into public.organization_members (organization_id, user_id, role, status)
    values (_org_id, _user_id, 'orbiter', 'active')
    on conflict (organization_id, user_id) do update
      set role = 'orbiter', status = 'active';

    if not _was_member then
      perform public.academy_record_audit_event(
        _org_id, 'orbiter_added', _user_id, null, 'organization_member', null,
        jsonb_build_object('email', _email_norm, 'role', 'orbiter', 'state', 'active'));
    else
      perform public.academy_record_audit_event(
        _org_id, 'orbiter_reactivated', _user_id, null, 'organization_member', null,
        jsonb_build_object('email', _email_norm, 'role', 'orbiter'));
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

  -- Safe identifiers only: email + granted tournaments/permissions. No tokens.
  perform public.academy_record_audit_event(
    _org_id, 'orbiter_invited', null, null, 'academy_orbiter_invite', _invite_id,
    jsonb_build_object(
      'email', _email_norm,
      'tournaments', coalesce(to_jsonb(_ids), '[]'::jsonb),
      'assignments', coalesce(_assignments, '[]'::jsonb)
    ));

  return jsonb_build_object('state', 'pending', 'invite_id', _invite_id);
end;
$$;

------------------------------------------------------------------------------
-- 5. Audited assignment-set replacement
------------------------------------------------------------------------------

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
  _removed record;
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

    -- Removed tournaments are revoked, never deleted. One event each so the
    -- admin can see WHICH tournament access was taken away.
    for _removed in
      select id, tournament_id, status, expires_at
        from public.orbiter_tournament_access
       where organization_id = _org_id
         and user_id = _user_id
         and status <> 'revoked'
         and not (tournament_id = any (_ids))
    loop
      update public.orbiter_tournament_access
         set status = 'revoked', revoked_at = now()
       where id = _removed.id;

      perform public.academy_record_audit_event(
        _org_id, 'orbiter_tournament_access_removed', _user_id, _removed.tournament_id,
        'orbiter_tournament_access', _removed.id,
        jsonb_build_object(
          'before', jsonb_build_object('status', _removed.status, 'expires_at', _removed.expires_at),
          'after', jsonb_build_object('status', 'revoked')
        ));
    end loop;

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

  perform public.academy_record_audit_event(
    _org_id, 'orbiter_invite_access_updated', null, null,
    'academy_orbiter_invite', _invite_id,
    jsonb_build_object(
      'after', jsonb_build_object('assignments', coalesce(_assignments, '[]'::jsonb)),
      'tournaments', coalesce(to_jsonb(_ids), '[]'::jsonb)
    ));

  return jsonb_build_object('state', 'pending', 'assignments', _kept);
end;
$$;

------------------------------------------------------------------------------
-- 6. Audited revoke / restore
------------------------------------------------------------------------------
-- Expiry / restore policy is unchanged: an assignment whose expiry has passed
-- still requires an explicit future expiry to come back.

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

    perform public.academy_record_audit_event(
      _org_id, 'orbiter_access_revoked', _current.user_id, _current.tournament_id,
      'orbiter_tournament_access', _access_id,
      jsonb_build_object(
        'before', jsonb_build_object('status', _current.status, 'expires_at', _current.expires_at),
        'after', jsonb_build_object('status', 'revoked')
      ));
    return jsonb_build_object('status', 'revoked');
  end if;

  if _action <> 'restore' then
    raise exception 'unknown action %', _action using errcode = '22023';
  end if;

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

  perform public.academy_record_audit_event(
    _org_id, 'orbiter_access_restored', _current.user_id, _current.tournament_id,
    'orbiter_tournament_access', _access_id,
    jsonb_build_object(
      'before', jsonb_build_object('status', _current.status, 'expires_at', _current.expires_at),
      'after', jsonb_build_object(
        'status', 'active', 'expires_at', coalesce(_expires_at, _current.expires_at))
    ));

  return jsonb_build_object('status', 'active');
end;
$$;

------------------------------------------------------------------------------
-- 7. Audited invite claim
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

    -- Actor here is the invitee themselves (they just became a member).
    perform public.academy_record_audit_event(
      _invite.organization_id, 'orbiter_invite_claimed', _uid, null,
      'academy_orbiter_invite', _invite.id,
      jsonb_build_object('email', _email, 'invited_by', _invite.invited_by));

    _claimed := _claimed + 1;
  end loop;

  return _claimed;
end;
$$;

-- Down:
-- drop function if exists public.academy_of_tournament(uuid);
-- drop function if exists public.academy_record_audit_event(uuid, text, uuid, uuid, text, uuid, jsonb);
-- drop table if exists public.academy_audit_log;
-- (re-run 20260839000000_academy_orbiter_management.sql to restore the
--  un-audited versions of the orbiter RPCs)
