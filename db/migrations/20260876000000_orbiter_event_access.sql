-- Migration: 0087 - Event-aware Orbiter access
-- Purpose: the Orbiter access model currently understands tournaments only.
--   The product model is now Event -> Tournaments (tournaments.event_id) with
--   standalone tournaments alongside. An assignment must therefore be able to
--   target EITHER one tournament OR one whole event.
--
-- Design (deliberately the smallest safe change):
--   * NO new access tables and NO second hierarchy. The existing
--     public.orbiter_tournament_access row gains a nullable event_id; exactly
--     one of (tournament_id, event_id) is set. Permissions/expiry/revocation
--     keep working exactly as before, per assignment row.
--   * Event-derived tournament access is RESOLVED AT READ TIME by joining
--     tournaments.event_id. Nothing is duplicated per tournament, so detaching
--     a tournament removes inherited access instantly, attaching one grants it
--     instantly, and moving it between events follows the new event.
--   * Existing rows are untouched: tournament_id stays set, event_id is null.
--
-- Depends on: 20260838000000, 20260839000000, 20260841000000 (audited RPCs),
--             20260843000000/20260845000000 (academy_provision_orbiter),
--             20260729001500_events.sql (tournaments.event_id)
-- Reversible: yes (see Down).

------------------------------------------------------------------------------
-- 1. Assignment target: tournament OR event
------------------------------------------------------------------------------

alter table public.orbiter_tournament_access
  add column if not exists event_id uuid references public.events(id) on delete cascade;

alter table public.orbiter_tournament_access
  alter column tournament_id drop not null;

do $$ begin
  alter table public.orbiter_tournament_access
    add constraint orbiter_access_target_chk
    check (num_nonnulls(tournament_id, event_id) = 1);
exception when duplicate_object then null; end $$;

-- (tournament_id, user_id) uniqueness already exists; NULL tournament_id rows
-- never collide there, so event rows need their own partial unique index.
create unique index if not exists orbiter_access_event_user_key
  on public.orbiter_tournament_access(event_id, user_id)
  where event_id is not null;

create index if not exists orbiter_access_event_idx
  on public.orbiter_tournament_access(event_id);

-- Both target kinds must belong to the assignment's academy.
create or replace function public.orbiter_access_org_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare _org uuid;
begin
  if new.tournament_id is not null then
    select organization_id into _org from public.tournaments where id = new.tournament_id;
    if _org is null then
      raise exception 'orbiter access: unknown tournament %', new.tournament_id;
    end if;
  else
    select organization_id into _org from public.events where id = new.event_id;
    if _org is null then
      raise exception 'orbiter access: unknown event %', new.event_id;
    end if;
  end if;
  if new.organization_id is distinct from _org then
    raise exception 'orbiter access: target belongs to another academy';
  end if;
  return new;
end;
$$;

------------------------------------------------------------------------------
-- 2. Read-time access resolution (direct assignment OR inherited from event)
------------------------------------------------------------------------------

create or replace function public.orbiter_has_event_access(_event_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.orbiter_tournament_access a
    where a.event_id = _event_id
      and a.user_id = auth.uid()
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

-- A tournament is reachable when the orbiter is assigned to the tournament
-- itself, or to the event the tournament CURRENTLY belongs to.
create or replace function public.orbiter_has_tournament_access(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.tournaments t
    join public.orbiter_tournament_access a
      on (a.tournament_id = t.id or (a.event_id is not null and a.event_id = t.event_id))
    where t.id = _tournament_id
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
    from public.tournaments t
    join public.orbiter_tournament_access a
      on (a.tournament_id = t.id or (a.event_id is not null and a.event_id = t.event_id))
    join public.orbiter_permissions p on p.access_id = a.id
    where t.id = _tournament_id
      and a.user_id = auth.uid()
      and p.permission = _permission
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

-- Orbiters must be able to SELECT the event row behind an event assignment
-- (name only; everything else is still policy-gated elsewhere).
drop policy if exists "events_select_orbiter" on public.events;
create policy "events_select_orbiter" on public.events for select to authenticated
  using (public.orbiter_has_event_access(id));

------------------------------------------------------------------------------
-- 3. Academy isolation for event targets
------------------------------------------------------------------------------

create or replace function public.assert_events_in_academy(_org_id uuid, _event_ids uuid[])
returns void language plpgsql stable security definer set search_path = public as $$
declare _bad uuid;
begin
  select e_id into _bad
  from unnest(coalesce(_event_ids, '{}'::uuid[])) as e_id
  where not exists (
    select 1 from public.events e where e.id = e_id and e.organization_id = _org_id
  )
  limit 1;
  if _bad is not null then
    raise exception 'forbidden: event % belongs to another academy', _bad
      using errcode = '42501';
  end if;
end;
$$;

------------------------------------------------------------------------------
-- 4. Audited assignment writer, now target-aware
------------------------------------------------------------------------------
-- Same audit vocabulary and same before/after detail as 20260841000000; the
-- event target is reported in the detail payload (audit tournament_id stays
-- null for event assignments because no single tournament is involved).

create or replace function public.apply_orbiter_target_assignment(
  _org_id uuid,
  _user_id uuid,
  _tournament_id uuid,
  _event_id uuid,
  _expires_at timestamptz,
  _permissions public.orbiter_permission[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  _access_id uuid;
  _before public.orbiter_tournament_access;
  _before_perms text[] := '{}';
  _after_perms text[];
begin
  if num_nonnulls(_tournament_id, _event_id) <> 1 then
    raise exception 'assignment must target exactly one tournament or one event'
      using errcode = '22023';
  end if;

  select * into _before from public.orbiter_tournament_access
   where user_id = _user_id
     and ((_tournament_id is not null and tournament_id = _tournament_id)
       or (_event_id is not null and event_id = _event_id));

  if _before.id is not null then
    select coalesce(array_agg(p.permission::text order by p.permission::text), '{}')
      into _before_perms
      from public.orbiter_permissions p where p.access_id = _before.id;

    update public.orbiter_tournament_access
       set status = 'active',
           expires_at = _expires_at,
           revoked_at = null,
           granted_by = auth.uid()
     where id = _before.id
    returning id into _access_id;
  else
    insert into public.orbiter_tournament_access
      (organization_id, tournament_id, event_id, user_id, status, expires_at, granted_by, revoked_at)
    values (_org_id, _tournament_id, _event_id, _user_id, 'active', _expires_at, auth.uid(), null)
    returning id into _access_id;
  end if;

  delete from public.orbiter_permissions where access_id = _access_id;
  insert into public.orbiter_permissions (access_id, permission)
  select _access_id, p from unnest(coalesce(_permissions, '{}')) as p
  on conflict (access_id, permission) do nothing;

  select coalesce(array_agg(p::text order by p::text), '{}')
    into _after_perms from unnest(coalesce(_permissions, '{}')) p;

  if _before.id is null then
    perform public.academy_record_audit_event(
      _org_id, 'orbiter_tournament_access_granted', _user_id, _tournament_id,
      'orbiter_tournament_access', _access_id,
      jsonb_build_object(
        'event_id', _event_id,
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
        'event_id', _event_id,
        'before', jsonb_build_object('status', _before.status, 'expires_at', _before.expires_at),
        'after', jsonb_build_object('status', 'active', 'expires_at', _expires_at)
      ));
  end if;

  if _before_perms is distinct from _after_perms then
    perform public.academy_record_audit_event(
      _org_id, 'orbiter_permissions_updated', _user_id, _tournament_id,
      'orbiter_tournament_access', _access_id,
      jsonb_build_object(
        'event_id', _event_id,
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
        'event_id', _event_id,
        'before', jsonb_build_object('expires_at', _before.expires_at),
        'after', jsonb_build_object('expires_at', _expires_at)
      ));
  end if;

  return _access_id;
end;
$$;

-- Backwards-compatible wrapper: the tournament-only signature still works.
create or replace function public.apply_orbiter_assignment(
  _org_id uuid,
  _user_id uuid,
  _tournament_id uuid,
  _expires_at timestamptz,
  _permissions public.orbiter_permission[]
) returns uuid language sql security definer set search_path = public as $$
  select public.apply_orbiter_target_assignment(
    _org_id, _user_id, _tournament_id, null, _expires_at, _permissions);
$$;

------------------------------------------------------------------------------
-- 5. Pending invites: same target model before the invitee signs up
------------------------------------------------------------------------------

alter table public.academy_orbiter_invite_assignments
  add column if not exists event_id uuid references public.events(id) on delete cascade;

alter table public.academy_orbiter_invite_assignments
  alter column tournament_id drop not null;

do $$ begin
  alter table public.academy_orbiter_invite_assignments
    add constraint orbiter_invite_assignment_target_chk
    check (num_nonnulls(tournament_id, event_id) = 1);
exception when duplicate_object then null; end $$;

create unique index if not exists orbiter_invite_assignment_event_key
  on public.academy_orbiter_invite_assignments(invite_id, event_id)
  where event_id is not null;

------------------------------------------------------------------------------
-- 6. Admin RPCs: accept event targets in the assignment payload
------------------------------------------------------------------------------
-- _assignments element: { "tournament_id": uuid|null, "event_id": uuid|null,
--                         "expires_at": iso|null, "permissions": [...] }
-- Exactly one of tournament_id / event_id per element.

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
  _tids uuid[];
  _eids uuid[];
  _was_member boolean;
begin
  perform public.assert_academy_admin(_org_id);
  if _email_norm = '' or _email_norm not like '%_@_%.__%' then
    raise exception 'invalid email address' using errcode = '22023';
  end if;

  select coalesce(array_agg((a ->> 'tournament_id')::uuid) filter (where a ->> 'tournament_id' is not null), '{}'),
         coalesce(array_agg((a ->> 'event_id')::uuid) filter (where a ->> 'event_id' is not null), '{}')
    into _tids, _eids
    from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a;
  perform public.assert_tournaments_in_academy(_org_id, _tids);
  perform public.assert_events_in_academy(_org_id, _eids);

  select id into _user_id from auth.users where lower(email) = _email_norm limit 1;

  if _user_id is not null then
    select role into _existing_role from public.organization_members
     where organization_id = _org_id and user_id = _user_id;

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
      perform public.apply_orbiter_target_assignment(
        _org_id,
        _user_id,
        nullif(_row ->> 'tournament_id', '')::uuid,
        nullif(_row ->> 'event_id', '')::uuid,
        nullif(_row ->> 'expires_at', '')::timestamptz,
        (select coalesce(array_agg(p::public.orbiter_permission), '{}')
           from jsonb_array_elements_text(coalesce(_row -> 'permissions', '[]'::jsonb)) p)
      );
    end loop;

    return jsonb_build_object('state', 'active', 'user_id', _user_id);
  end if;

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
    (invite_id, tournament_id, event_id, status, expires_at, permissions)
  select
    _invite_id,
    nullif(a ->> 'tournament_id', '')::uuid,
    nullif(a ->> 'event_id', '')::uuid,
    'active',
    nullif(a ->> 'expires_at', '')::timestamptz,
    (select coalesce(array_agg(p::public.orbiter_permission), '{}')
       from jsonb_array_elements_text(coalesce(a -> 'permissions', '[]'::jsonb)) p)
  from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a;

  perform public.academy_record_audit_event(
    _org_id, 'orbiter_invited', null, null, 'academy_orbiter_invite', _invite_id,
    jsonb_build_object(
      'email', _email_norm,
      'tournaments', coalesce(to_jsonb(_tids), '[]'::jsonb),
      'events', coalesce(to_jsonb(_eids), '[]'::jsonb),
      'assignments', coalesce(_assignments, '[]'::jsonb)
    ));

  return jsonb_build_object('state', 'pending', 'invite_id', _invite_id);
end;
$$;

create or replace function public.academy_save_orbiter_access(
  _org_id uuid,
  _user_id uuid default null,
  _invite_id uuid default null,
  _assignments jsonb default '[]'::jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _row jsonb;
  _tids uuid[];
  _eids uuid[];
  _kept int := 0;
  _removed record;
begin
  perform public.assert_academy_admin(_org_id);
  if (_user_id is null) = (_invite_id is null) then
    raise exception 'specify exactly one of _user_id / _invite_id' using errcode = '22023';
  end if;

  select coalesce(array_agg((a ->> 'tournament_id')::uuid) filter (where a ->> 'tournament_id' is not null), '{}'),
         coalesce(array_agg((a ->> 'event_id')::uuid) filter (where a ->> 'event_id' is not null), '{}')
    into _tids, _eids
    from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a;
  _tids := coalesce(_tids, '{}'::uuid[]);
  _eids := coalesce(_eids, '{}'::uuid[]);
  perform public.assert_tournaments_in_academy(_org_id, _tids);
  perform public.assert_events_in_academy(_org_id, _eids);

  if _user_id is not null then
    if public.academy_role_of(_org_id, _user_id) <> 'orbiter' then
      raise exception 'target user is not an orbiter of this academy' using errcode = '42501';
    end if;

    for _row in select a from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a loop
      perform public.apply_orbiter_target_assignment(
        _org_id,
        _user_id,
        nullif(_row ->> 'tournament_id', '')::uuid,
        nullif(_row ->> 'event_id', '')::uuid,
        nullif(_row ->> 'expires_at', '')::timestamptz,
        (select coalesce(array_agg(p::public.orbiter_permission), '{}')
           from jsonb_array_elements_text(coalesce(_row -> 'permissions', '[]'::jsonb)) p)
      );
      _kept := _kept + 1;
    end loop;

    -- Removed targets are revoked, never deleted.
    for _removed in
      select id, tournament_id, event_id, status, expires_at
        from public.orbiter_tournament_access
       where organization_id = _org_id
         and user_id = _user_id
         and status <> 'revoked'
         and not (
           (tournament_id is not null and tournament_id = any (_tids))
           or (event_id is not null and event_id = any (_eids))
         )
    loop
      update public.orbiter_tournament_access
         set status = 'revoked', revoked_at = now()
       where id = _removed.id;

      perform public.academy_record_audit_event(
        _org_id, 'orbiter_tournament_access_removed', _user_id, _removed.tournament_id,
        'orbiter_tournament_access', _removed.id,
        jsonb_build_object(
          'event_id', _removed.event_id,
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
    if nullif(_row ->> 'event_id', '') is not null then
      insert into public.academy_orbiter_invite_assignments
        (invite_id, event_id, status, expires_at, permissions)
      values (
        _invite_id,
        (_row ->> 'event_id')::uuid,
        'active',
        nullif(_row ->> 'expires_at', '')::timestamptz,
        (select coalesce(array_agg(p::public.orbiter_permission), '{}')
           from jsonb_array_elements_text(coalesce(_row -> 'permissions', '[]'::jsonb)) p)
      )
      on conflict (invite_id, event_id) where event_id is not null do update
        set status = 'active',
            expires_at = excluded.expires_at,
            permissions = excluded.permissions;
    else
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
    end if;
    _kept := _kept + 1;
  end loop;

  update public.academy_orbiter_invite_assignments
     set status = 'revoked'
   where invite_id = _invite_id
     and status <> 'revoked'
     and not (
       (tournament_id is not null and tournament_id = any (_tids))
       or (event_id is not null and event_id = any (_eids))
     );

  perform public.academy_record_audit_event(
    _org_id, 'orbiter_invite_access_updated', null, null,
    'academy_orbiter_invite', _invite_id,
    jsonb_build_object(
      'after', jsonb_build_object('assignments', coalesce(_assignments, '[]'::jsonb)),
      'tournaments', coalesce(to_jsonb(_tids), '[]'::jsonb),
      'events', coalesce(to_jsonb(_eids), '[]'::jsonb)
    ));

  return jsonb_build_object('state', 'pending', 'assignments', _kept);
end;
$$;

create or replace function public.academy_provision_orbiter(
  _org_id uuid,
  _user_id uuid,
  _email text,
  _display_name text default null,
  _assignments jsonb default '[]'::jsonb,
  _must_change_password boolean default true
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _email_norm text := lower(trim(coalesce(_email, '')));
  _existing_role public.org_role;
  _was_member boolean;
  _tids uuid[];
  _eids uuid[];
  _row jsonb;
begin
  perform public.assert_academy_admin(_org_id);

  if _user_id is null then
    raise exception 'user id is required' using errcode = '22023';
  end if;
  if _email_norm = '' or _email_norm not like '%_@_%.__%' then
    raise exception 'invalid email address' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = _user_id) then
    raise exception 'account does not exist' using errcode = '22023';
  end if;

  select coalesce(array_agg((a ->> 'tournament_id')::uuid) filter (where a ->> 'tournament_id' is not null), '{}'),
         coalesce(array_agg((a ->> 'event_id')::uuid) filter (where a ->> 'event_id' is not null), '{}')
    into _tids, _eids
    from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a;
  perform public.assert_tournaments_in_academy(_org_id, _tids);
  perform public.assert_events_in_academy(_org_id, _eids);

  select role into _existing_role from public.organization_members
   where organization_id = _org_id and user_id = _user_id;

  if _existing_role is not null and _existing_role <> 'orbiter' then
    raise exception 'cannot convert academy % into an orbiter', _existing_role
      using errcode = '42501';
  end if;
  _was_member := _existing_role is not null;

  insert into public.organization_members
    (organization_id, user_id, role, status, must_change_password)
  values (_org_id, _user_id, 'orbiter', 'active', coalesce(_must_change_password, true))
  on conflict (organization_id, user_id) do update
    set role = 'orbiter',
        status = 'active',
        must_change_password = coalesce(_must_change_password, true);

  if not _was_member then
    perform public.academy_record_audit_event(
      _org_id, 'orbiter_account_created', _user_id, null, 'organization_member', null,
      jsonb_build_object(
        'email', _email_norm,
        'role', 'orbiter',
        'state', 'active',
        'display_name', nullif(trim(coalesce(_display_name, '')), ''),
        'must_change_password', coalesce(_must_change_password, true)));
  else
    perform public.academy_record_audit_event(
      _org_id, 'orbiter_credentials_reset', _user_id, null, 'organization_member', null,
      jsonb_build_object(
        'email', _email_norm,
        'role', 'orbiter',
        'must_change_password', coalesce(_must_change_password, true)));
  end if;

  for _row in select a from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a loop
    perform public.apply_orbiter_target_assignment(
      _org_id,
      _user_id,
      nullif(_row ->> 'tournament_id', '')::uuid,
      nullif(_row ->> 'event_id', '')::uuid,
      nullif(_row ->> 'expires_at', '')::timestamptz,
      (select coalesce(array_agg(p::public.orbiter_permission), '{}')
         from jsonb_array_elements_text(coalesce(_row -> 'permissions', '[]'::jsonb)) p)
    );
  end loop;

  update public.academy_orbiter_invites
     set status = 'superseded'
   where organization_id = _org_id
     and lower(email) = _email_norm
     and status = 'pending';

  return jsonb_build_object(
    'state', 'active',
    'user_id', _user_id,
    'was_member', _was_member,
    'must_change_password', coalesce(_must_change_password, true));
end;
$$;

------------------------------------------------------------------------------
-- 7. Invite claim: materialize event assignments too
------------------------------------------------------------------------------

create or replace function public.claim_academy_orbiter_invites()
returns integer language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid();
  _email text;
  _invite record;
  _assignment record;
  _access_id uuid;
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
      select id into _access_id from public.orbiter_tournament_access
       where user_id = _uid
         and ((_assignment.tournament_id is not null
               and tournament_id = _assignment.tournament_id)
           or (_assignment.event_id is not null and event_id = _assignment.event_id));

      if _access_id is null then
        insert into public.orbiter_tournament_access
          (organization_id, tournament_id, event_id, user_id, status, expires_at, granted_by)
        values (_invite.organization_id, _assignment.tournament_id, _assignment.event_id, _uid,
                'active', _assignment.expires_at, _invite.invited_by)
        returning id into _access_id;
      else
        update public.orbiter_tournament_access
           set status = 'active', expires_at = _assignment.expires_at, revoked_at = null
         where id = _access_id;
      end if;

      insert into public.orbiter_permissions (access_id, permission)
      select _access_id, p from unnest(coalesce(_assignment.permissions, '{}')) p
      on conflict (access_id, permission) do nothing;
    end loop;

    update public.academy_orbiter_invites
       set status = 'accepted', accepted_user_id = _uid, accepted_at = now()
     where id = _invite.id;

    perform public.academy_record_audit_event(
      _invite.organization_id, 'orbiter_invite_claimed', _uid, null,
      'academy_orbiter_invite', _invite.id,
      jsonb_build_object('email', _email, 'invited_by', _invite.invited_by));

    _claimed := _claimed + 1;
  end loop;

  return _claimed;
end;
$$;

------------------------------------------------------------------------------
-- 8. Function grants (every RPC asserts academy admin internally)
------------------------------------------------------------------------------

revoke all on function public.apply_orbiter_target_assignment(
  uuid, uuid, uuid, uuid, timestamptz, public.orbiter_permission[]) from public;
revoke all on function public.assert_events_in_academy(uuid, uuid[]) from public;

grant execute on function public.orbiter_has_event_access(uuid) to authenticated;
grant execute on function public.academy_invite_orbiter(uuid, text, text, jsonb) to authenticated;
grant execute on function public.academy_save_orbiter_access(uuid, uuid, uuid, jsonb) to authenticated;
grant execute on function public.academy_provision_orbiter(uuid, uuid, text, text, jsonb, boolean)
  to authenticated;
grant execute on function public.claim_academy_orbiter_invites() to authenticated;

-- Down:
-- drop policy if exists "events_select_orbiter" on public.events;
-- drop function if exists public.orbiter_has_event_access(uuid);
-- drop function if exists public.assert_events_in_academy(uuid, uuid[]);
-- drop function if exists public.apply_orbiter_target_assignment(
--   uuid, uuid, uuid, uuid, timestamptz, public.orbiter_permission[]);
-- alter table public.academy_orbiter_invite_assignments
--   drop constraint orbiter_invite_assignment_target_chk, drop column event_id;
-- alter table public.orbiter_tournament_access
--   drop constraint orbiter_access_target_chk, drop column event_id;
-- (re-run 20260841000000 + 20260845000000 to restore the tournament-only RPCs)
