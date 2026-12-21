-- REVIEW REQUIRED: do not apply to production without approval.
--
-- Fix: correcting an Arbiter's email to an address that already belongs to a
-- ChessManager account used to fail with "already associated with another
-- account or invitation". Contact correction still never touches Auth, but the
-- organizer now gets a specific reason and can EXPLICITLY give the existing
-- account the Arbiter's access instead (academy_link_orbiter_existing_account).
--
-- Impact on existing data: no table or column changes. Existing Auth users,
-- sign-in emails, passwords, memberships, roles, ownership, assignments,
-- expiries, revocations and audit rows are never rewritten. Linking only ADDS
-- an orbiter membership (when the account has none in this academy) and ADDS
-- assignments the account does not already hold live.

-- 1. Correction now reports WHICH conflict blocked it (hint), so the server can
--    offer the safe next step. Behaviour is otherwise unchanged.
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

-- 2. Explicit, organizer-confirmed association with an existing account.
--    Copies the source Arbiter's LIVE assignments onto the account that owns
--    _email. Never changes the target's sign-in email, password, roles in any
--    academy, or grants it already holds. The source record is left untouched
--    so the organizer decides separately whether to remove it.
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
revoke all on function public.academy_link_orbiter_existing_account(uuid, uuid, text) from public, anon;
grant execute on function public.academy_link_orbiter_existing_account(uuid, uuid, text) to authenticated, service_role;
