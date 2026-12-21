-- Migration: 0032 - tournament player field visibility
-- Purpose: make the player attributes a tournament actually uses an explicit,
--          server-authoritative fact so player tables stop rendering
--          meaningless values (e.g. "Rating 0" for an unrated tournament).
--
-- Additive only. No existing column, policy, grant or constraint is modified.
--
-- Source of truth resolution order (implemented once, here, so organizer and
-- public surfaces can never disagree):
--   1. tournaments.player_fields when the organizer set it explicitly.
--   2. Otherwise, derived from the tournament's registration form field types
--      (registration_field_type already has 'rating' / 'federation' / 'club').
--   3. Otherwise (no form at all) the historical default: rating + federation.
--
-- Only these three contextual attributes are configurable. Seed, name,
-- participation and actions are always shown; registration numbers keep their
-- own existing architecture; phone/email/dob/gender/external id are never
-- table columns.

alter table public.tournaments
  add column if not exists player_fields text[];

alter table public.tournaments
  add constraint tournaments_player_fields_allowed
  check (
    player_fields is null
    or player_fields <@ array['rating', 'federation', 'club']::text[]
  );

comment on column public.tournaments.player_fields is
  'Explicit contextual player attributes shown in tournament player tables. NULL = derive from the registration form (see public.tournament_player_fields).';

create or replace function public.tournament_player_fields(_tournament_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t record;
  derived text[];
  has_form boolean;
begin
  select id, is_public, organization_id, player_fields, registration_form_id
    into t
    from public.tournaments
   where id = _tournament_id;

  if t.id is null then
    return null;
  end if;

  -- Readability mirrors the tournaments SELECT policies: public tournaments are
  -- readable by anyone, private ones only by org members / platform admins.
  if not (
    t.is_public
    or public.is_org_member(t.organization_id, 'member')
    or public.has_role(auth.uid(), 'admin')
  ) then
    return null;
  end if;

  if t.player_fields is not null then
    return t.player_fields;
  end if;

  select exists (
    select 1 from public.registration_forms f
     where f.tournament_id = t.id or f.id = t.registration_form_id
  ) into has_form;

  if has_form then
    select coalesce(array_agg(distinct ff.field_type::text), '{}'::text[])
      into derived
      from public.registration_form_fields ff
      join public.registration_forms f on f.id = ff.form_id
     where (f.tournament_id = t.id or f.id = t.registration_form_id)
       and ff.field_type in ('rating', 'federation', 'club');
    return derived;
  end if;

  -- No registration configuration exists: preserve historical behaviour.
  return array['rating', 'federation']::text[];
end
$$;

grant execute on function public.tournament_player_fields(uuid) to anon, authenticated, service_role;

-- Down:
-- drop function if exists public.tournament_player_fields(uuid);
-- alter table public.tournaments drop constraint if exists tournaments_player_fields_allowed;
-- alter table public.tournaments drop column if exists player_fields;
