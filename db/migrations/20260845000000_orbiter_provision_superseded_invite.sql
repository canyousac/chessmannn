-- Migration: 0066 - academy_provision_orbiter closes legacy invites correctly
-- Purpose: replace the invalid 'claimed' enum literal (see 20260844000000) with
--   the real 'superseded' state, and stop recording an admin-created account as
--   if the invitee had claimed the invitation: accepted_user_id / accepted_at
--   stay NULL, because nobody accepted anything.
--
--   Everything else in the function is byte-for-byte the behaviour shipped in
--   20260843000000: same admin assertion, same cross-academy tournament check,
--   same owner/admin/member demotion guard, same idempotent membership upsert,
--   same assignment loop, same audit events, same return shape.
--
-- Depends on: 20260843000000_orbiter_direct_onboarding.sql,
--             20260844000000_orbiter_invite_superseded_enum.sql
-- Data safety: no rows are deleted; legacy invite history is preserved.
-- Reversible: yes (re-create the previous function body).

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

  -- A legacy pending invite for the same email is now redundant. It was NOT
  -- claimed by the invitee and it was NOT revoked by an admin: the direct
  -- account creation superseded it. accepted_user_id/accepted_at stay null.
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

grant execute on function public.academy_provision_orbiter(uuid, uuid, text, text, jsonb, boolean)
  to authenticated;

------------------------------------------------------------------------------
-- Down
------------------------------------------------------------------------------
-- Re-create the 20260843000000 version of academy_provision_orbiter.
