-- REVIEW REQUIRED: do not apply to production without approval.
-- Contacts are organization-local notification addresses, NOT login identities.
create or replace function public.academy_audit_action_category(_action text)
returns text language sql immutable set search_path = public as $$
  select case
    when _action in (
      'orbiter_invited', 'orbiter_invite_claimed', 'orbiter_invite_access_updated',
      'orbiter_added', 'orbiter_account_created', 'orbiter_credentials_reset',
      'orbiter_password_reset', 'orbiter_password_changed', 'orbiter_reactivated',
      'orbiter_removed', 'orbiter_restored', 'orbiter_deleted',
      'orbiter_tournament_access_granted', 'orbiter_tournament_access_removed',
      'orbiter_permissions_updated', 'orbiter_expiry_changed', 'orbiter_access_revoked',
      'orbiter_access_restored', 'orbiter_details_updated'
    ) then 'access'
    when _action in ('checkin_marked', 'checkin_bulk', 'checkin_undone', 'round_generated',
      'round_published', 'result_recorded', 'result_updated') then 'operation'
    else null
  end;
$$;
revoke all on function public.academy_audit_action_category(text) from public;
grant execute on function public.academy_audit_action_category(text) to authenticated, service_role;

create table if not exists public.academy_orbiter_contacts (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null check (email = lower(btrim(email))),
  display_name text,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id),
  unique (organization_id, email)
);
grant select on public.academy_orbiter_contacts to authenticated;
grant all on public.academy_orbiter_contacts to service_role;
alter table public.academy_orbiter_contacts enable row level security;
drop policy if exists orbiter_contacts_admin_read on public.academy_orbiter_contacts;
create policy orbiter_contacts_admin_read on public.academy_orbiter_contacts
  for select to authenticated using (public.is_org_member(organization_id, 'admin'));

-- All invite writers (including legacy RPCs) share the correction lock/check.
create or replace function public.guard_orbiter_invite_contact_collision()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text, 0));
  if new.status = 'pending' and exists (
    select 1 from public.academy_orbiter_contacts where organization_id = new.organization_id
      and email = lower(btrim(new.email))
  ) then
    raise exception 'This email is already associated with an Arbiter contact' using errcode = '23505';
  end if;
  return new;
end $$;
revoke all on function public.guard_orbiter_invite_contact_collision() from public;
drop trigger if exists orbiter_invite_contact_collision on public.academy_orbiter_invites;
create trigger orbiter_invite_contact_collision before insert or update of email, status
  on public.academy_orbiter_invites for each row execute function public.guard_orbiter_invite_contact_collision();

create table if not exists public.academy_orbiter_email_attempts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  recipient text not null,
  revision integer not null,
  fingerprint text not null,
  status text not null default 'sending' check (status in ('sending', 'accepted', 'failed', 'not_configured')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  error text,
  message_id text
);
grant select on public.academy_orbiter_email_attempts to authenticated;
grant all on public.academy_orbiter_email_attempts to service_role;
alter table public.academy_orbiter_email_attempts enable row level security;
drop policy if exists orbiter_email_admin_read on public.academy_orbiter_email_attempts;
create policy orbiter_email_admin_read on public.academy_orbiter_email_attempts
  for select to authenticated using (public.is_org_member(organization_id, 'admin'));
create index if not exists orbiter_email_latest_idx on public.academy_orbiter_email_attempts
  (organization_id, user_id, started_at desc);

create or replace function public.academy_update_orbiter_details(
  _org_id uuid, _user_id uuid, _email text, _display_name text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _normalized text := lower(btrim(_email));
  _before public.academy_orbiter_contacts;
  _changed boolean;
begin
  perform public.assert_academy_admin(_org_id);
  -- Serialize competing corrections and invitation requests within the academy.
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
  -- Cross-account collisions are checked by the trusted RPC, not exposed as a directory.
  if exists (select 1 from auth.users where id <> _user_id and lower(btrim(email)) = _normalized)
    or exists (select 1 from public.academy_orbiter_contacts where organization_id = _org_id
      and user_id <> _user_id and email = _normalized)
    or exists (select 1 from public.academy_orbiter_invites where organization_id = _org_id
      and status = 'pending' and lower(btrim(email)) = _normalized) then
    raise exception 'This email is already associated with another account or invitation' using errcode = '23505';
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

-- Reserve delivery atomically. Failed/ambiguous requests reuse their attempt key;
-- accepted sends can be explicitly resent after a short accidental-click guard.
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

create or replace function public.academy_finish_orbiter_email(
  _org_id uuid, _attempt_id uuid, _status text, _error text, _message_id text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if _status not in ('accepted', 'failed', 'not_configured') then
    raise exception 'Invalid email outcome' using errcode = '22023';
  end if;
  update public.academy_orbiter_email_attempts set status = _status, finished_at = now(),
    error = left(_error, 500), message_id = _message_id
    where id = _attempt_id and organization_id = _org_id and status = 'sending';
end $$;

revoke all on function public.academy_update_orbiter_details(uuid, uuid, text, text) from public;
revoke all on function public.academy_begin_orbiter_email(uuid, uuid, text) from public;
revoke all on function public.academy_finish_orbiter_email(uuid, uuid, text, text, text) from public;
grant execute on function public.academy_update_orbiter_details(uuid, uuid, text, text) to authenticated;
grant execute on function public.academy_begin_orbiter_email(uuid, uuid, text) to authenticated;
-- Only trusted server delivery may finalize an attempt; users cannot forge acceptance.
grant execute on function public.academy_finish_orbiter_email(uuid, uuid, text, text, text) to service_role;