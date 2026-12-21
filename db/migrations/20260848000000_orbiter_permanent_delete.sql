-- Migration: permanent Orbiter deletion (additive; soft Remove/Restore unchanged)
--
-- Adds:
--   * audit vocabulary for 'orbiter_deleted'
--   * academy_prepare_orbiter_deletion()  -- authorize, capture identity, AUDIT FIRST
--   * academy_finalize_orbiter_deletion() -- delete access/permissions/invites/membership
--   * academy_audit_log.target_user_id keeps historical ids after the auth user is gone
--
-- The Supabase Auth user itself is deleted by the server function (Auth Admin
-- API), between prepare and finalize. Nothing here touches tournaments,
-- players, registrations, check-ins, rounds, pairings, results or playoffs.
--
-- Depends on: 20260847000000_orbiter_admin_actions.sql
-- Reversible: yes (see Down).

------------------------------------------------------------------------------
-- 1. Audit vocabulary (same shape as 20260847000000 + 'orbiter_deleted')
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
      'orbiter_deleted',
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
-- 2. Audit retention: the trail outlives the account
------------------------------------------------------------------------------
-- target_user_id referenced auth.users ON DELETE SET NULL, which would erase
-- the identity of a deleted Orbiter from the trail. The column becomes plain
-- historical data instead; no audit row is ever deleted or cascaded.
alter table public.academy_audit_log
  drop constraint if exists academy_audit_log_target_user_id_fkey;

------------------------------------------------------------------------------
-- 3. Prepare: authorize + capture identity + write the audit event FIRST
------------------------------------------------------------------------------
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

revoke all on function public.academy_prepare_orbiter_deletion(uuid, uuid) from public;
grant execute on function public.academy_prepare_orbiter_deletion(uuid, uuid) to authenticated;

------------------------------------------------------------------------------
-- 4. Finalize: remove the Orbiter's identity/access records only
------------------------------------------------------------------------------
-- Idempotent: deleting the auth user already cascades some of these rows, so
-- this runs as a single transactional cleanup that is safe to repeat.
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

revoke all on function public.academy_finalize_orbiter_deletion(uuid, uuid, text) from public;
grant execute on function public.academy_finalize_orbiter_deletion(uuid, uuid, text) to authenticated;

-- Down:
-- drop function if exists public.academy_finalize_orbiter_deletion(uuid, uuid, text);
-- drop function if exists public.academy_prepare_orbiter_deletion(uuid, uuid);
-- alter table public.academy_audit_log
--   add constraint academy_audit_log_target_user_id_fkey
--   foreign key (target_user_id) references auth.users(id) on delete set null;
-- (restore the 20260847000000 version of academy_audit_action_category)
