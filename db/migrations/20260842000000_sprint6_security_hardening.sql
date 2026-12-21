------------------------------------------------------------------------------
-- Sprint 6 — security hardening of the trusted audit writer and admin helpers.
--
-- Findings closed here:
--
-- 1. academy_record_audit_event accepted ANY action string and ANY metadata
--    from any active academy member (including Orbiters). An Orbiter could
--    therefore forge access-lifecycle events ("orbiter_permissions_updated"),
--    write events for tournaments they are not assigned to, or flood the log.
--    The actor was always derived server-side, so identity could not be
--    spoofed — but the event vocabulary could.
--    => action is now validated against a fixed allowlist, metadata must be a
--       JSON object, and Orbiter callers may only write operational events for
--       a tournament they currently hold live access to (plus the single
--       self-service 'orbiter_invite_claimed' event raised while claiming).
--
-- 2. academy_role_of(org, user) was executable by every authenticated user and
--    leaked the role of any user in any academy.
--    => it now returns a role only to academy admins/owners of that academy,
--       to platform admins, or to the user asking about themselves.
--
-- Everything else about the audit table is unchanged: RPC-only writes, no
-- client INSERT/UPDATE/DELETE grants, admin-only academy-scoped reads.
------------------------------------------------------------------------------

------------------------------------------------------------------------------
-- 1. Allowlisted audit vocabulary (mirrors src/services/academy/audit-events.ts)
------------------------------------------------------------------------------

create or replace function public.academy_audit_action_category(_action text)
returns text language sql immutable set search_path = public as $$
  select case
    when _action in (
      'orbiter_invited',
      'orbiter_invite_claimed',
      'orbiter_invite_access_updated',
      'orbiter_added',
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

------------------------------------------------------------------------------
-- 2. Hardened trusted writer
------------------------------------------------------------------------------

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

  -- Fixed vocabulary: clients cannot invent event types.
  _category := public.academy_audit_action_category(_action_clean);
  if _category is null then
    raise exception 'unknown audit action %', _action_clean using errcode = '22023';
  end if;

  -- Metadata must be a JSON object so the admin view never has to defend
  -- against scalars/arrays, and stays bounded in size.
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

  -- Orbiters are operators, not administrators of the trail: they may only
  -- record operational events, and only for a tournament whose access is live.
  if _role = 'orbiter' then
    if _action_clean = 'orbiter_invite_claimed' then
      -- Self-service claim path (claim_academy_orbiter_invites): the actor and
      -- the target are the same person.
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
-- 3. academy_role_of no longer leaks memberships across academies
------------------------------------------------------------------------------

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

revoke all on function public.academy_role_of(uuid, uuid) from public;
grant execute on function public.academy_role_of(uuid, uuid) to authenticated;
grant execute on function public.academy_role_of(uuid, uuid) to service_role;

-- Internal assertion helpers are only meaningful inside SECURITY DEFINER RPCs;
-- keep them off the Data API surface entirely.
revoke all on function public.assert_academy_admin(uuid) from public;
revoke all on function public.assert_tournaments_in_academy(uuid, uuid[]) from public;

-- Down:
-- (re-run 20260841000000_academy_audit_log.sql to restore the permissive
--  academy_record_audit_event, and 20260839000000_academy_orbiter_management.sql
--  to restore the unrestricted academy_role_of)
-- drop function if exists public.academy_audit_action_category(text);
