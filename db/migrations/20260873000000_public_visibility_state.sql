-- Public visibility state for shareable event and tournament URLs.
--
-- Problem: anonymous row-level security makes "this record exists but the
-- organizer has taken it offline" and "this slug never existed" look
-- identical — both read back as zero rows. Spectators therefore get a
-- not-found page for a link that is perfectly valid, just temporarily
-- offline.
--
-- Fix: one narrow SECURITY DEFINER function that answers a single question
-- and nothing else: is this slug 'online', 'offline' or 'missing'. No name,
-- no dates, no venue, no organizer, no ids — nothing that a public policy
-- does not already permit — leaves the function.
--
-- Sources of truth are unchanged:
--   * events      -> lifecycle status ('draft' is the offline state, exactly
--                    as the existing public event read defines it)
--   * tournaments -> is_public
--
-- This migration adds NO table, NO column, NO enum and changes NO policy,
-- organizer permission, lifecycle rule, registration, round, standings or
-- payment behaviour. It is additive and read-only.
--
-- Down:
--   drop function if exists public.public_visibility_state(text, text);

create or replace function public.public_visibility_state(_entity text, _slug text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when _entity = 'event' then
      coalesce(
        (
          select case when e.status <> 'draft' then 'online' else 'offline' end
          from public.events e
          where e.slug = _slug
          limit 1
        ),
        'missing'
      )
    when _entity = 'tournament' then
      coalesce(
        (
          select case when t.is_public then 'online' else 'offline' end
          from public.tournaments t
          where t.slug = _slug
          limit 1
        ),
        'missing'
      )
    else 'missing'
  end;
$$;

revoke all on function public.public_visibility_state(text, text) from public;
grant execute on function public.public_visibility_state(text, text) to anon;
grant execute on function public.public_visibility_state(text, text) to authenticated;
grant execute on function public.public_visibility_state(text, text) to service_role;
