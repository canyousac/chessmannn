-- ROLLBACK for 20261107000000_arbiter_record_identity.sql. REVIEW ONLY.
-- Validated against a disposable database (tests/academy/arbiter-identity-staging.test.ts).
-- Never run against production without explicit approval and a fresh backup.
-- Restores: legacy orbiter memberships, auth.users foreign keys, original RLS
-- policies and the pre-migration function bodies. Aborts (changes nothing) when a
-- record cannot be represented in the legacy one-account-per-seat model.
begin;
set local check_function_bodies = off;

do $$ begin
  -- Legacy seats live in organization_members (one row per account per academy).
  if exists (select 1 from public.academy_arbiter_records r
      join public.organization_members m on m.organization_id=r.organization_id and m.user_id=r.auth_user_id
      where r.retired_at is null and r.auth_user_id is not null) then
    raise exception 'Rollback blocked: an Arbiter record is linked to an account that is already staff in the same academy; resolve manually'
      using errcode='P0001';
  end if;
  if exists (select 1 from public.academy_arbiter_records r
      where r.retired_at is null and r.auth_user_id is not null
      group by r.organization_id, r.auth_user_id having count(*)>1) then
    raise exception 'Rollback blocked: one account is linked to several Arbiter records in one academy' using errcode='P0001';
  end if;
  -- Retired or unlinked records keep their history under the original ID, which must still be a real account.
  if exists (select 1 from public.orbiter_tournament_access a
      join public.academy_arbiter_records r on r.organization_id=a.organization_id and r.id=a.user_id
      where coalesce(r.auth_user_id, r.id) not in (select id from auth.users)) then
    raise exception 'Rollback blocked: access history belongs to an account that no longer exists' using errcode='P0001';
  end if;
  if exists (select 1 from public.orbiter_tournament_access a
      join public.academy_arbiter_records r on r.organization_id=a.organization_id and r.id=a.user_id
      join public.orbiter_tournament_access b on b.tournament_id=a.tournament_id and b.id<>a.id
      join public.academy_arbiter_records rb on rb.organization_id=b.organization_id and rb.id=b.user_id
      where coalesce(r.auth_user_id,r.id)=coalesce(rb.auth_user_id,rb.id)) then
    raise exception 'Rollback blocked: two records would merge onto one tournament grant' using errcode='P0001';
  end if;
end $$;

alter table public.orbiter_tournament_access drop constraint if exists orbiter_access_record_fkey;
alter table public.academy_orbiter_contacts drop constraint if exists arbiter_contacts_record_fkey;
alter table public.academy_orbiter_email_attempts drop constraint if exists arbiter_attempts_record_fkey;

-- Legacy rows are keyed by the Auth account; re-associated records move to their linked account.
create temporary table _arbiter_map on commit drop as
  select organization_id, id, coalesce(auth_user_id, id) as account_id from public.academy_arbiter_records;
update public.orbiter_tournament_access a set user_id=m.account_id from _arbiter_map m
  where m.organization_id=a.organization_id and m.id=a.user_id and m.account_id<>a.user_id;
update public.academy_orbiter_contacts c set user_id=m.account_id from _arbiter_map m
  where m.organization_id=c.organization_id and m.id=c.user_id and m.account_id<>c.user_id;
update public.academy_orbiter_email_attempts c set user_id=m.account_id from _arbiter_map m
  where m.organization_id=c.organization_id and m.id=c.user_id and m.account_id<>c.user_id;

insert into public.organization_members(organization_id,user_id,role,status,must_change_password,created_at,updated_at)
select r.organization_id, r.auth_user_id, 'orbiter', r.status, r.must_change_password, r.created_at, r.updated_at
from public.academy_arbiter_records r where r.retired_at is null and r.auth_user_id is not null;

alter table public.orbiter_tournament_access add constraint orbiter_tournament_access_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.academy_orbiter_contacts add constraint academy_orbiter_contacts_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.academy_orbiter_email_attempts add constraint academy_orbiter_email_attempts_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;

drop policy if exists orbiter_access_select on public.orbiter_tournament_access;
create policy orbiter_access_select on public.orbiter_tournament_access for select to authenticated
  using (user_id = auth.uid() or public.is_org_member(organization_id,'admin') or public.has_role(auth.uid(),'admin'));
drop policy if exists orbiter_permissions_select on public.orbiter_permissions;
create policy orbiter_permissions_select on public.orbiter_permissions for select to authenticated
  using (exists (select 1 from public.orbiter_tournament_access a where a.id = access_id
    and (a.user_id = auth.uid() or public.is_org_member(a.organization_id,'admin') or public.has_role(auth.uid(),'admin'))));
grant delete on public.orbiter_tournament_access, public.orbiter_permissions to authenticated;

drop function public.academy_invite_orbiter(uuid,text,text,jsonb);
alter function public.academy_invite_orbiter_legacy_identity(uuid,text,text,jsonb) rename to academy_invite_orbiter;
grant execute on function public.academy_invite_orbiter(uuid,text,text,jsonb) to authenticated;
drop function public.bootstrap_default_org(text);
alter function public.bootstrap_default_org_legacy_identity(text) rename to bootstrap_default_org;
grant execute on function public.bootstrap_default_org(text) to authenticated;

-- academy_begin_orbiter_email: restored from 20261105000000_orbiter_contact_notifications.sql
create or replace function public.academy_begin_orbiter_email(_org_id uuid, _user_id uuid, _fingerprint text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _email text;
  _name text;
  _revision integer := 0;
  _last public.academy_orbiter_email_attempts;
  _id uuid;
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text, 0));
  if not exists (select 1 from public.organization_members where organization_id = _org_id
    and user_id = _user_id and role = 'orbiter' and status = 'active') then
    raise exception 'This Arbiter is not active in your academy' using errcode = '42501';
  end if;
  select coalesce(c.email, p.email), coalesce(c.display_name, p.display_name), coalesce(c.revision, 0)
    into _email, _name, _revision from public.profiles p
    left join public.academy_orbiter_contacts c on c.organization_id = _org_id and c.user_id = p.id
    where p.id = _user_id;
  if _email is null then raise exception 'Arbiter email is unavailable' using errcode = '22023'; end if;
  select * into _last from public.academy_orbiter_email_attempts
    where organization_id = _org_id and user_id = _user_id order by started_at desc limit 1;
  if _last.id is not null and _last.recipient = _email and _last.revision = _revision
    and _last.started_at > now() - interval '60 seconds' then
    return jsonb_build_object('allowed', false, 'error', 'Please wait a minute before sending another email.');
  end if;
  if _last.id is not null and _last.status <> 'accepted' and _last.recipient = _email
    and _last.revision = _revision and _last.fingerprint = _fingerprint
    and _last.started_at > now() - interval '23 hours' then
    _id := _last.id;
    update public.academy_orbiter_email_attempts set status = 'sending', started_at = now(),
      finished_at = null, error = null where id = _id;
  else
    insert into public.academy_orbiter_email_attempts (organization_id, user_id, recipient, revision, fingerprint)
      values (_org_id, _user_id, _email, _revision, _fingerprint) returning id into _id;
  end if;
  return jsonb_build_object('allowed', true, 'attemptId', _id, 'email', _email, 'displayName', _name);
end $$;

-- academy_complete_password_change: restored from 20260843000000_orbiter_direct_onboarding.sql
create or replace function public.academy_complete_password_change(
  _org_id uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid();
  _updated int := 0;
begin
  if _uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if _org_id is null then
    raise exception 'academy is required' using errcode = '22023';
  end if;

  update public.organization_members
     set must_change_password = false
   where organization_id = _org_id
     and user_id = _uid
     and must_change_password;
  get diagnostics _updated = row_count;

  if _updated > 0 then
    perform public.academy_record_audit_event(
      _org_id, 'orbiter_password_changed', _uid, null, 'organization_member', null,
      jsonb_build_object('self_service', true));
  end if;

  return jsonb_build_object('cleared', _updated > 0);
end;
$$;

-- academy_finalize_orbiter_deletion: restored from 20260848000000_orbiter_permanent_delete.sql
create or replace function public.academy_finalize_orbiter_deletion(
  _org_id uuid,
  _user_id uuid,
  _email text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _member public.organization_members;
  _access int := 0;
  _perms int := 0;
  _invites int := 0;
  _members int := 0;
begin
  perform public.assert_academy_admin(_org_id);

  select * into _member from public.organization_members
   where organization_id = _org_id and user_id = _user_id;
  -- The membership row may already be gone (auth cascade); when it still
  -- exists it must belong to an orbiter of THIS academy.
  if _member.user_id is not null and _member.role <> 'orbiter' then
    raise exception 'forbidden: target is not an orbiter' using errcode = '42501';
  end if;

  delete from public.orbiter_permissions p
   using public.orbiter_tournament_access a
   where p.access_id = a.id
     and a.organization_id = _org_id
     and a.user_id = _user_id;
  get diagnostics _perms = row_count;

  delete from public.orbiter_tournament_access
   where organization_id = _org_id and user_id = _user_id;
  get diagnostics _access = row_count;

  if _email is not null and _email <> '' then
    delete from public.academy_orbiter_invites
     where organization_id = _org_id and lower(email) = lower(_email);
    get diagnostics _invites = row_count;
  end if;

  delete from public.organization_members
   where organization_id = _org_id and user_id = _user_id and role = 'orbiter';
  get diagnostics _members = row_count;

  return jsonb_build_object(
    'deleted_permissions', _perms,
    'deleted_assignments', _access,
    'deleted_invites', _invites,
    'deleted_memberships', _members);
end;
$$;

-- academy_link_orbiter_existing_account: restored from 20261106000000_orbiter_link_existing_account.sql
create or replace function public.academy_link_orbiter_existing_account(
  _org_id uuid, _source_user_id uuid, _email text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _normalized text := lower(btrim(coalesce(_email, '')));
  _target uuid;
  _match_count int;
  _target_role public.org_role;
  _target_status text;
  _src record;
  _added int := 0;
  _skipped int := 0;
begin
  perform public.assert_academy_admin(_org_id);
  -- Same lock as correction + invites: concurrent requests serialize.
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text, 0));

  if not exists (select 1 from public.organization_members where organization_id = _org_id
    and user_id = _source_user_id and role = 'orbiter') then
    raise exception 'This person is not an Arbiter of your academy' using errcode = '42501';
  end if;

  select count(*), min(id::text)::uuid into _match_count, _target
    from auth.users where lower(btrim(email)) = _normalized;
  if _match_count = 0 then
    return jsonb_build_object('state', 'no_account');
  end if;
  if _match_count > 1 then
    -- Ambiguous identity: never pick one.
    raise exception 'More than one account matches this email; contact support'
      using errcode = '23505', hint = 'ambiguous_identity';
  end if;
  if _target = _source_user_id then
    return jsonb_build_object('state', 'same_account', 'userId', _target);
  end if;

  select role, status::text into _target_role, _target_status from public.organization_members
    where organization_id = _org_id and user_id = _target;
  if _target_role is not null and _target_role <> 'orbiter' then
    -- Owners/admins/members already have academy access; never downgrade them.
    return jsonb_build_object('state', 'already_staff', 'userId', _target,
      'role', _target_role::text);
  end if;

  if _target_role is null then
    insert into public.organization_members (organization_id, user_id, role, status, must_change_password)
      values (_org_id, _target, 'orbiter', 'active', false);
    perform public.academy_record_audit_event(_org_id, 'orbiter_added', _target, null,
      'organization_member', null, jsonb_build_object('email', _normalized, 'role', 'orbiter',
        'state', 'active', 'linked_existing_account', true, 'source_user_id', _source_user_id));
  elsif _target_status <> 'active' then
    update public.organization_members set status = 'active'
      where organization_id = _org_id and user_id = _target;
    perform public.academy_record_audit_event(_org_id, 'orbiter_reactivated', _target, null,
      'organization_member', null, jsonb_build_object('email', _normalized, 'role', 'orbiter',
        'linked_existing_account', true, 'source_user_id', _source_user_id));
  end if;

  for _src in
    select a.id, a.tournament_id, a.event_id, a.expires_at
      from public.orbiter_tournament_access a
     where a.organization_id = _org_id and a.user_id = _source_user_id
       and a.status = 'active' and (a.expires_at is null or a.expires_at > now())
  loop
    if exists (select 1 from public.orbiter_tournament_access t
        where t.user_id = _target and t.status = 'active'
          and (t.expires_at is null or t.expires_at > now())
          and ((_src.tournament_id is not null and t.tournament_id = _src.tournament_id)
            or (_src.event_id is not null and t.event_id = _src.event_id))) then
      -- Already live for the target: keep its own expiry and permissions.
      _skipped := _skipped + 1;
    else
      perform public.apply_orbiter_target_assignment(_org_id, _target, _src.tournament_id,
        _src.event_id, _src.expires_at,
        (select coalesce(array_agg(p.permission), '{}') from public.orbiter_permissions p
          where p.access_id = _src.id));
      _added := _added + 1;
    end if;
  end loop;

  -- A pending invite to this exact address in this academy is the same person.
  update public.academy_orbiter_invites set status = 'superseded'
    where organization_id = _org_id and lower(btrim(email)) = _normalized and status = 'pending';

  return jsonb_build_object('state', 'linked', 'userId', _target,
    'added', _added, 'skipped', _skipped);
end $$;

-- academy_orbiter_reset_target: restored from 20260847000000_orbiter_admin_actions.sql
create or replace function public.academy_orbiter_reset_target(_org_id uuid, _user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  _member public.organization_members;
  _email text;
begin
  perform public.assert_academy_admin(_org_id);
  if _user_id is null then
    raise exception 'user id is required' using errcode = '22023';
  end if;

  select * into _member from public.organization_members
   where organization_id = _org_id and user_id = _user_id;

  if _member.user_id is null then
    raise exception 'forbidden: user is not a member of this academy' using errcode = '42501';
  end if;
  if _member.role <> 'orbiter' then
    raise exception 'forbidden: target is not an orbiter' using errcode = '42501';
  end if;
  if _member.status <> 'active' then
    raise exception 'forbidden: orbiter access has been removed; restore it first'
      using errcode = '42501';
  end if;

  select u.email into _email from auth.users u where u.id = _user_id;
  if _email is null or _email = '' then
    raise exception 'orbiter account has no email address' using errcode = '22023';
  end if;

  return jsonb_build_object('user_id', _user_id, 'email', lower(_email));
end;
$$;

-- academy_prepare_orbiter_deletion: restored from 20260848000000_orbiter_permanent_delete.sql
create or replace function public.academy_prepare_orbiter_deletion(_org_id uuid, _user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _member public.organization_members;
  _email text;
begin
  perform public.assert_academy_admin(_org_id);
  if _user_id is null then
    raise exception 'user id is required' using errcode = '22023';
  end if;
  if _user_id = auth.uid() then
    raise exception 'forbidden: you cannot delete your own account' using errcode = '42501';
  end if;

  select * into _member from public.organization_members
   where organization_id = _org_id and user_id = _user_id;

  if _member.user_id is null then
    raise exception 'forbidden: user is not a member of this academy' using errcode = '42501';
  end if;
  if _member.role <> 'orbiter' then
    raise exception 'forbidden: target is not an orbiter' using errcode = '42501';
  end if;

  select lower(u.email) into _email from auth.users u where u.id = _user_id;

  -- Audit BEFORE any deletion, and never any credential material.
  perform public.academy_record_audit_event(
    _org_id, 'orbiter_deleted', _user_id, null, 'organization_member', null,
    jsonb_build_object('target_user_id', _user_id, 'target_email', _email));

  return jsonb_build_object('user_id', _user_id, 'email', _email);
end;
$$;

-- academy_provision_orbiter: restored from 20260876000000_orbiter_event_access.sql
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

-- academy_record_audit_event: restored from 20260843000000_orbiter_direct_onboarding.sql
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
  _action_clean text := trim(coalesce(_action, ''));
  _category text;
  _meta jsonb := coalesce(_metadata, '{}'::jsonb);
  _id uuid;
begin
  if _uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if _org_id is null or _action_clean = '' then
    raise exception 'organization and action are required' using errcode = '22023';
  end if;

  _category := public.academy_audit_action_category(_action_clean);
  if _category is null then
    raise exception 'unknown audit action %', _action_clean using errcode = '22023';
  end if;

  if jsonb_typeof(_meta) <> 'object' then
    raise exception 'audit metadata must be a json object' using errcode = '22023';
  end if;
  if length(_meta::text) > 8000 then
    raise exception 'audit metadata too large' using errcode = '22023';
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

  if _role = 'orbiter' then
    if _action_clean in ('orbiter_invite_claimed', 'orbiter_password_changed') then
      -- Self-service paths: the actor and the target are the same person.
      if _target_user_id is distinct from _uid then
        raise exception 'forbidden: orbiters may only record their own claim'
          using errcode = '42501';
      end if;
    elsif _category <> 'operation' then
      raise exception 'forbidden: orbiters may not record access events'
        using errcode = '42501';
    elsif _target_tournament_id is null
       or not public.orbiter_has_tournament_access(_target_tournament_id) then
      raise exception 'forbidden: no live access to this tournament'
        using errcode = '42501';
    end if;
  end if;

  insert into public.academy_audit_log
    (organization_id, actor_user_id, actor_role, action, target_user_id,
     target_tournament_id, target_type, target_id, metadata)
  values
    (_org_id, _uid, _role, _action_clean, _target_user_id,
     _target_tournament_id, _target_type, _target_id, _meta)
  returning id into _id;

  return _id;
end;
$$;

-- academy_role: restored from 20260838000000_academy_orbiter_foundation.sql
create or replace function public.academy_role(_org_id uuid)
returns public.org_role language sql stable security definer set search_path = public as $$
  select m.role from public.organization_members m
  where m.organization_id = _org_id
    and m.user_id = auth.uid()
    and m.status = 'active'
  limit 1;
$$;

-- academy_role_of: restored from 20260842000000_sprint6_security_hardening.sql
create or replace function public.academy_role_of(_org_id uuid, _user_id uuid)
returns public.org_role language sql stable security definer set search_path = public as $$
  select m.role from public.organization_members m
  where m.organization_id = _org_id
    and m.user_id = _user_id
    and m.status = 'active'
    and (
      _user_id = auth.uid()
      or public.is_org_member(_org_id, 'admin')
      or public.has_role(auth.uid(), 'admin')
    )
  limit 1;
$$;

-- academy_set_orbiter_membership: restored from 20260847000000_orbiter_admin_actions.sql
create or replace function public.academy_set_orbiter_membership(
  _org_id uuid,
  _user_id uuid,
  _action text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _member public.organization_members;
  _revoked int := 0;
begin
  perform public.assert_academy_admin(_org_id);
  if _action not in ('remove', 'restore') then
    raise exception 'unknown action %', _action using errcode = '22023';
  end if;

  select * into _member from public.organization_members
   where organization_id = _org_id and user_id = _user_id;
  if _member.user_id is null then
    raise exception 'forbidden: user is not a member of this academy' using errcode = '42501';
  end if;
  if _member.role <> 'orbiter' then
    raise exception 'forbidden: target is not an orbiter' using errcode = '42501';
  end if;

  if _action = 'remove' then
    update public.orbiter_tournament_access
       set status = 'revoked', revoked_at = now()
     where organization_id = _org_id and user_id = _user_id and status <> 'revoked';
    get diagnostics _revoked = row_count;

    update public.organization_members
       set status = 'suspended'
     where organization_id = _org_id and user_id = _user_id;

    perform public.academy_record_audit_event(
      _org_id, 'orbiter_removed', _user_id, null, 'organization_member', null,
      jsonb_build_object('revoked_assignments', _revoked));

    return jsonb_build_object('status', 'suspended', 'revoked_assignments', _revoked);
  end if;

  update public.organization_members
     set status = 'active'
   where organization_id = _org_id and user_id = _user_id;

  -- Tournament assignments are deliberately NOT auto-restored: the admin
  -- re-grants them through the existing access dialog.
  perform public.academy_record_audit_event(
    _org_id, 'orbiter_restored', _user_id, null, 'organization_member', null,
    '{}'::jsonb);

  return jsonb_build_object('status', 'active', 'revoked_assignments', 0);
end;
$$;

-- academy_update_orbiter_details: restored from 20261106000000_orbiter_link_existing_account.sql
create or replace function public.academy_update_orbiter_details(
  _org_id uuid, _user_id uuid, _email text, _display_name text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _normalized text := lower(btrim(_email));
  _before public.academy_orbiter_contacts;
  _changed boolean;
begin
  perform public.assert_academy_admin(_org_id);
  perform pg_advisory_xact_lock(hashtextextended(_org_id::text, 0));
  if not exists (select 1 from public.organization_members where organization_id = _org_id
    and user_id = _user_id and role = 'orbiter') then
    raise exception 'This person is not an Arbiter of your academy' using errcode = '42501';
  end if;
  if _normalized is null or length(_normalized) > 254 or
     _normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if length(coalesce(_display_name, '')) > 120 then
    raise exception 'Name must be at most 120 characters' using errcode = '22023';
  end if;
  -- Only reachable by an authorized academy admin (asserted above).
  if exists (select 1 from auth.users where id <> _user_id and lower(btrim(email)) = _normalized) then
    raise exception 'This email belongs to another ChessManager account'
      using errcode = '23505', hint = 'existing_account';
  end if;
  if exists (select 1 from public.academy_orbiter_contacts where organization_id = _org_id
      and user_id <> _user_id and email = _normalized) then
    raise exception 'This email is already used by another Arbiter in your academy'
      using errcode = '23505', hint = 'contact_conflict';
  end if;
  if exists (select 1 from public.academy_orbiter_invites where organization_id = _org_id
      and status = 'pending' and lower(btrim(email)) = _normalized) then
    raise exception 'This email has a pending Arbiter invitation in your academy'
      using errcode = '23505', hint = 'pending_invite';
  end if;
  select * into _before from public.academy_orbiter_contacts
    where organization_id = _org_id and user_id = _user_id;
  _changed := coalesce(_before.email, (select lower(btrim(email)) from auth.users where id = _user_id))
    is distinct from _normalized;
  insert into public.academy_orbiter_contacts (organization_id, user_id, email, display_name)
    values (_org_id, _user_id, _normalized, nullif(btrim(_display_name), ''))
    on conflict (organization_id, user_id) do update
      set email = excluded.email, display_name = excluded.display_name,
          revision = academy_orbiter_contacts.revision + case
            when academy_orbiter_contacts.email is distinct from excluded.email
              or academy_orbiter_contacts.display_name is distinct from excluded.display_name
            then 1 else 0 end, updated_at = now();
  perform public.academy_record_audit_event(_org_id, 'orbiter_details_updated', _user_id,
    null, 'orbiter_contact', _user_id,
    jsonb_build_object('before', jsonb_build_object('email', _before.email, 'display_name', _before.display_name),
      'after', jsonb_build_object('email', _normalized, 'display_name', nullif(btrim(_display_name), '')),
      'account_unchanged', true));
  return jsonb_build_object('email', _normalized, 'displayName', nullif(btrim(_display_name), ''),
    'emailChanged', _changed);
end $$;

-- claim_academy_orbiter_invites: restored from 20260876000000_orbiter_event_access.sql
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

-- is_org_member: restored from 20260838000000_academy_orbiter_foundation.sql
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

-- orbiter_has_event_access: restored from 20260876000000_orbiter_event_access.sql
create or replace function public.orbiter_has_event_access(_event_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.orbiter_tournament_access a
    where a.event_id = _event_id
      and a.user_id = auth.uid()
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

-- orbiter_has_event_permission: restored from 20260990000000_orbiter_player_edit_and_event_registrations.sql
create or replace function public.orbiter_has_event_permission(
  _event_id uuid,
  _permission public.orbiter_permission
) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.orbiter_tournament_access a
    join public.orbiter_permissions p on p.access_id = a.id
    where a.event_id = _event_id
      and a.user_id = auth.uid()
      and p.permission = _permission
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

-- orbiter_has_permission: restored from 20260876000000_orbiter_event_access.sql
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

-- orbiter_has_tournament_access: restored from 20260876000000_orbiter_event_access.sql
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

-- orbiter_has_write_permission: restored from 20260840000000_orbiter_operation_authorization.sql
create or replace function public.orbiter_has_write_permission(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.orbiter_tournament_access a
    join public.orbiter_permissions p on p.access_id = a.id
    where a.tournament_id = _tournament_id
      and a.user_id = auth.uid()
      and p.permission in ('checkin', 'rounds', 'playoff', 'results')
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

-- orbiter_host_organization_names: restored from 20260980000000_orbiter_host_organization_names.sql
create or replace function public.orbiter_host_organization_names()
returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select o.id, o.name
  from public.organizations o
  where exists (
    select 1 from public.orbiter_tournament_access a
    where a.organization_id = o.id
      and a.user_id = auth.uid()
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

drop function if exists public.academy_edit_arbiter_record(uuid,uuid,text,text);
drop function if exists public.academy_retire_arbiter_record(uuid,uuid);
drop function if exists public.arbiter_record_is_current_user(uuid,uuid);
drop function if exists public.academy_my_arbiter_records();
drop table public.academy_arbiter_records;

commit;
