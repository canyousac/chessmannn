-- Migration: 0080 - profile usernames (additive)
-- Purpose: allow sign-in with a username in addition to an email address.
--
--   * profiles.username  -- nullable, so every pre-existing account keeps
--                           working with email login untouched.
--   * unique index on lower(username) -> database-enforced uniqueness, which is
--     what makes two concurrent signups of the same username safe (the loser
--     gets a 23505 and is told "Username is already taken.").
--   * public.username_available(text)  -- boolean only, callable by anon so the
--     signup form can validate on blur without any privileged lookup.
--   * public.set_my_username(text)     -- authenticated callers claim their own
--     username (auth.uid() only, never another user's row).
--   * public.email_for_username(text)  -- returns the account email for a
--     username. Deliberately NOT granted to anon/authenticated: only the
--     server (service_role) may resolve it, so a browser can never turn a
--     username into an email address.
--
-- No existing table, identity, policy or grant is modified or loosened.
-- Reversible: yes (see Down).

alter table public.profiles add column if not exists username text;

-- Format is enforced in the database as well as in the UI so a direct API
-- write cannot store a malformed handle.
alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles add constraint profiles_username_format
  check (username is null or username ~ '^[a-z0-9_]{3,30}$');

create unique index if not exists profiles_username_lower_key
  on public.profiles (lower(username))
  where username is not null;

------------------------------------------------------------------------------
-- Availability check (safe for anonymous callers: boolean, no PII)
------------------------------------------------------------------------------
create or replace function public.username_available(_username text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when lower(trim(coalesce(_username, ''))) !~ '^[a-z0-9_]{3,30}$' then false
    else not exists (
      select 1 from public.profiles p
      where lower(p.username) = lower(trim(_username))
    )
  end;
$$;

revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated, service_role;

------------------------------------------------------------------------------
-- Claim a username for the calling user (self only)
------------------------------------------------------------------------------
create or replace function public.set_my_username(_username text)
returns text language plpgsql security definer set search_path = public as $$
declare
  _norm text := lower(trim(coalesce(_username, '')));
  _uid uuid := auth.uid();
begin
  if _uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if _norm !~ '^[a-z0-9_]{3,30}$' then
    raise exception 'invalid username' using errcode = '22023';
  end if;

  insert into public.profiles (id, username)
  values (_uid, _norm)
  on conflict (id) do update set username = _norm;

  return _norm;
end;
$$;

revoke all on function public.set_my_username(text) from public;
grant execute on function public.set_my_username(text) to authenticated, service_role;

------------------------------------------------------------------------------
-- Server-only username -> email resolution
------------------------------------------------------------------------------
create or replace function public.email_for_username(_username text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(p.email, u.email)
  from public.profiles p
  left join auth.users u on u.id = p.id
  where lower(p.username) = lower(trim(coalesce(_username, '')))
  limit 1;
$$;

revoke all on function public.email_for_username(text) from public;
revoke all on function public.email_for_username(text) from anon, authenticated;
grant execute on function public.email_for_username(text) to service_role;

-- Down:
-- drop function public.email_for_username(text);
-- drop function public.set_my_username(text);
-- drop function public.username_available(text);
-- drop index public.profiles_username_lower_key;
-- alter table public.profiles drop constraint profiles_username_format;
-- alter table public.profiles drop column username;
