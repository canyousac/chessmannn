-- Migration: 0033 - tournament player display configuration
-- Purpose: extend the existing (0032) `tournaments.player_fields`
--          configuration into the full organizer-facing "Player display"
--          setting. ONE authoritative configuration column is kept; no second
--          competing column or table is introduced.
--
-- Additive only:
--   * widens the allowed value set of tournaments.player_fields,
--   * updates public.tournament_player_fields defaults/derivation,
--   * extends public.public_tournament_players with the (non-sensitive) club
--     name so public player tables can honour the Club toggle.
--
-- Configurable player-identity/profile attributes:
--   registration_number, rating, federation, club, gender, dob, external_id
-- Player name is always displayed and is NOT configurable.
-- Email and phone are never display columns and are never exposed publicly.
--
-- Resolution order (unchanged shape, updated defaults):
--   1. tournaments.player_fields when the organizer configured it explicitly.
--   2. Otherwise derived from the registration form field types
--      (rating / federation / club) plus registration_number, which was always
--      rendered historically.
--   3. Otherwise the historical default: registration_number + rating +
--      federation.

alter table public.tournaments
  drop constraint if exists tournaments_player_fields_allowed;

alter table public.tournaments
  add constraint tournaments_player_fields_allowed
  check (
    player_fields is null
    or player_fields <@ array[
      'registration_number', 'rating', 'federation', 'club',
      'gender', 'dob', 'external_id'
    ]::text[]
  );

comment on column public.tournaments.player_fields is
  'Explicit player-identity columns shown in tournament player tables, public pages and reports (Player display setting). NULL = derive (see public.tournament_player_fields). Never contains email/phone.';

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
    -- Registration numbers were always rendered before this setting existed.
    return array['registration_number']::text[] || coalesce(derived, '{}'::text[]);
  end if;

  return array['registration_number', 'rating', 'federation']::text[];
end
$$;

grant execute on function public.tournament_player_fields(uuid) to anon, authenticated, service_role;

-- Public player projection gains the club name only. PII (email, phone, dob,
-- gender) and organizer-internal identifiers stay out of the public API.
drop function if exists public.public_tournament_players(uuid);

create or replace function public.public_tournament_players(_tournament_id uuid)
returns table (
  id uuid,
  name text,
  rating int,
  federation text,
  club_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.name, p.rating, p.federation, c.name as club_name
  from public.tournament_players tp
  join public.players p on p.id = tp.player_id
  join public.tournaments t on t.id = tp.tournament_id
  left join public.clubs c on c.id = p.club_id
  where tp.tournament_id = _tournament_id
    and (
      t.is_public
      or public.is_org_member(t.organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    );
$$;

revoke all on function public.public_tournament_players(uuid) from public;
grant execute on function public.public_tournament_players(uuid) to anon, authenticated, service_role;

-- Down:
-- (restore migration 20260832000000 definitions)
