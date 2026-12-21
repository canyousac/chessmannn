-- Migration: 0064 - Orbiter direct onboarding (temporary password)
-- Purpose: replace the "pending email invitation" onboarding mechanism with
--   admin-created Orbiter accounts:
--
--     admin creates the account -> temporary password handed over ->
--     first login forces a password change.
--
--   Nothing about the role model, the authorization gate or the audit trail is
--   rebuilt: this migration only adds
--     * organization_members.must_change_password (membership-level flag)
--     * academy_provision_orbiter()        -- membership + assignments for a
--                                             user the server just created
--     * academy_complete_password_change() -- academy-specific clear of the flag
--
--   The legacy invite tables/RPCs are left in place so existing pending rows
--   keep working; academy_provision_orbiter supersedes a matching pending
--   invite instead of leaving a duplicate row behind.
--
-- Depends on: 20260838000000_academy_orbiter_foundation.sql,
--             20260841000000_academy_audit_log.sql
-- Reversible: yes (see Down).

------------------------------------------------------------------------------
-- 1. Membership-level "must change password" flag
------------------------------------------------------------------------------
-- Stored per membership (not on auth.users) so it is academy-scoped and
-- readable through the same RLS the rest of the membership row uses.
alter table public.organization_members
  add column if not exists must_change_password boolean not null default false;

------------------------------------------------------------------------------
-- 2. Provision an Orbiter for an already-created auth user
------------------------------------------------------------------------------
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
  _ids uuid[];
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

  select array_agg((a ->> 'tournament_id')::uuid)
    into _ids from jsonb_array_elements(coalesce(_assignments, '[]'::jsonb)) a;
  perform public.assert_tournaments_in_academy(_org_id, coalesce(_ids, '{}'::uuid[]));

  select role into _existing_role from public.organization_members
   where organization_id = _org_id and user_id = _user_id;

  -- Never demote an academy owner/admin/member into an orbiter here.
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
    perform public.apply_orbiter_assignment(
      _org_id,
      _user_id,
      (_row ->> 'tournament_id')::uuid,
      nullif(_row ->> 'expires_at', '')::timestamptz,
      (select coalesce(array_agg(p::public.orbiter_permission), '{}')
         from jsonb_array_elements_text(coalesce(_row -> 'permissions', '[]'::jsonb)) p)
    );
  end loop;

  -- A legacy pending invite for the same email is now redundant.
  update public.academy_orbiter_invites
     set status = 'claimed',
         accepted_user_id = _user_id,
         accepted_at = now()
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

grant execute on function public.academy_provision_orbiter(uuid, uuid, text, text, jsonb, boolean)
  to authenticated;

------------------------------------------------------------------------------
-- 3. Academy-specific completion of the forced password change
------------------------------------------------------------------------------
-- Academy-specific by design: the caller passes the academy whose membership
-- they are completing onboarding for, so a person who belongs to several
-- academies clears exactly one flag and produces one audit event in the right
-- academy. Only the caller's OWN membership can ever be touched.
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

grant execute on function public.academy_complete_password_change(uuid) to authenticated;

------------------------------------------------------------------------------
-- 4. Audit vocabulary + writer: the three onboarding events
------------------------------------------------------------------------------
-- Extends the Sprint 6 allowlist (20260842000000) — same shape, three added
-- access actions. Mirrors src/services/academy/audit-events.ts.
create or replace function public.academy_audit_action_category(_action text)
returns text language sql immutable set search_path = public as $$
  select case
    when _action in (
      'orbiter_invited',
      'orbiter_invite_claimed',
      'orbiter_invite_access_updated',
      'orbiter_added',
      'orbiter_account_created',
      'orbiter_credentials_reset',
      'orbiter_password_changed',
      'orbiter_reactivated',
      'orbiter_tournament_access_granted',
      'orbiter_tournament_access_removed',
      'orbiter_permissions_updated',
      'orbiter_expiry_changed',
      'orbiter_access_revoked',
      'orbiter_access_restored'
    ) then 'access'
    when _action in (
      'checkin_marked',
      'checkin_bulk',
      'checkin_undone',
      'round_generated',
      'round_published',
      'result_recorded',
      'result_updated'
    ) then 'operation'
    else null
  end;
$$;

revoke all on function public.academy_audit_action_category(text) from public;
grant execute on function public.academy_audit_action_category(text) to authenticated;
grant execute on function public.academy_audit_action_category(text) to service_role;

-- Same hardened writer as 20260842000000, with ONE change: the orbiter
-- self-service branch also covers 'orbiter_password_changed', because the
-- forced first-login password change is performed by the orbiter about
-- themselves. Every other guard is unchanged.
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

revoke all on function public.academy_record_audit_event(uuid, text, uuid, uuid, text, uuid, jsonb)
  from public;
grant execute on function public.academy_record_audit_event(uuid, text, uuid, uuid, text, uuid, jsonb)
  to authenticated;

------------------------------------------------------------------------------
-- Down
------------------------------------------------------------------------------
-- drop function if exists public.academy_complete_password_change(uuid);
-- drop function if exists public.academy_provision_orbiter(uuid, uuid, text, text, jsonb, boolean);
-- alter table public.organization_members drop column if exists must_change_password;
