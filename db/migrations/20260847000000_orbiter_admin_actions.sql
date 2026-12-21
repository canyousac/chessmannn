-- Migration: Sprint 7 — Orbiter admin actions (temporary password reset + removal)
-- Purpose: three additive, minimal pieces on top of the existing Orbiter model:
--   * audit vocabulary for 'orbiter_password_reset', 'orbiter_removed',
--     'orbiter_restored'
--   * academy_orbiter_reset_target()   -- read-only authorization + email lookup
--   * academy_mark_orbiter_password_reset() -- must_change_password + audit
--   * academy_set_orbiter_membership() -- remove/restore academy access
--
-- No new table, no password storage: the temporary password only ever exists in
-- the server function that generates it and in the one-time response.
--
-- Depends on: 20260843000000_orbiter_direct_onboarding.sql
-- Reversible: yes (see Down).

------------------------------------------------------------------------------
-- 1. Audit vocabulary (extends 20260843000000 — same shape, three new actions)
------------------------------------------------------------------------------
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
      'orbiter_password_reset',
      'orbiter_password_changed',
      'orbiter_reactivated',
      'orbiter_removed',
      'orbiter_restored',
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

------------------------------------------------------------------------------
-- 2. Read-only guard: is this user a reset-eligible orbiter of this academy?
------------------------------------------------------------------------------
-- Returns the orbiter's email so the server function never has to trust a
-- client-supplied address. Raises for every disallowed target (owner, admin,
-- member, another academy's user, unknown user, removed membership).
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

revoke all on function public.academy_orbiter_reset_target(uuid, uuid) from public;
grant execute on function public.academy_orbiter_reset_target(uuid, uuid) to authenticated;

------------------------------------------------------------------------------
-- 3. Post-reset bookkeeping: force the password change + audit the event
------------------------------------------------------------------------------
-- The temporary password itself is NEVER passed to, stored by, or logged from
-- this function: only the fact that a reset happened is recorded.
create or replace function public.academy_mark_orbiter_password_reset(
  _org_id uuid,
  _user_id uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare _email text;
begin
  _email := public.academy_orbiter_reset_target(_org_id, _user_id) ->> 'email';

  update public.organization_members
     set must_change_password = true
   where organization_id = _org_id and user_id = _user_id;

  perform public.academy_record_audit_event(
    _org_id, 'orbiter_password_reset', _user_id, null, 'organization_member', null,
    jsonb_build_object('target_user_id', _user_id, 'target_email', _email));

  return jsonb_build_object('user_id', _user_id, 'must_change_password', true);
end;
$$;

revoke all on function public.academy_mark_orbiter_password_reset(uuid, uuid) from public;
grant execute on function public.academy_mark_orbiter_password_reset(uuid, uuid) to authenticated;

------------------------------------------------------------------------------
-- 4. Remove / restore academy access for an orbiter (never a delete)
------------------------------------------------------------------------------
-- Remove: membership is suspended and every live tournament assignment is
-- revoked. Rows are preserved so assignment history and the audit trail stay
-- intact; the auth user is never touched.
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

revoke all on function public.academy_set_orbiter_membership(uuid, uuid, text) from public;
grant execute on function public.academy_set_orbiter_membership(uuid, uuid, text) to authenticated;

-- Down:
-- drop function if exists public.academy_set_orbiter_membership(uuid, uuid, text);
-- drop function if exists public.academy_mark_orbiter_password_reset(uuid, uuid);
-- drop function if exists public.academy_orbiter_reset_target(uuid, uuid);
-- (restore the 20260843000000 version of academy_audit_action_category)
