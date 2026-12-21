-- Migration: 0034 - public check-in display columns
-- Purpose: extend the EXISTING authoritative Player display configuration
--          (tournaments.player_fields, migrations 0032/0033) with three
--          additional, independent display attributes:
--            check_in_status, checked_in_time, check_in_method
--
-- Additive only. No new configuration architecture, no new configuration
-- table/column, no change to check-in records or check-in behaviour.
--
-- Defaults: the derivation rules in public.tournament_player_fields are NOT
-- changed, so existing tournaments (explicit configuration or derived) never
-- start exposing check-in information. The new attributes are only ever shown
-- when the organizer explicitly enables them.

alter table public.tournaments
  drop constraint if exists tournaments_player_fields_allowed;

alter table public.tournaments
  add constraint tournaments_player_fields_allowed
  check (
    player_fields is null
    or player_fields <@ array[
      'registration_number', 'rating', 'federation', 'club',
      'gender', 'dob', 'external_id',
      'check_in_status', 'checked_in_time', 'check_in_method'
    ]::text[]
  );

comment on column public.tournaments.player_fields is
  'Explicit player display columns shown in tournament player tables, public pages and reports (Player display setting). NULL = derive (see public.tournament_player_fields). Never contains email/phone.';

-- Minimal public projection of the canonical check-in record
-- (public.registration_checkins, migration 20260826000000). Read-only.
--
-- Exposes exactly three facts per player: whether they checked in, when, and
-- through which canonical method ('manual' | 'qr' | 'kiosk' | 'import').
-- No registration id, email, phone, payment, note, token or operator identity
-- is projected. Rows are strictly scoped to the requested tournament, and the
-- readability predicate mirrors the tournaments SELECT policies, so a private
-- tournament never leaks and one tournament can never surface another's data.
--
-- Defence in depth: the function returns nothing at all unless the tournament's
-- own Player display configuration enables at least one check-in attribute.
create or replace function public.public_tournament_checkin_display(_tournament_id uuid)
returns table (
  player_id uuid,
  checked_in boolean,
  checked_in_at timestamptz,
  method text
)
language sql
stable
security definer
set search_path = public
as $$
  select r.player_id,
         c.checked_in,
         case when c.checked_in then c.checked_in_at else null end as checked_in_at,
         case when c.checked_in then c.method else null end as method
  from public.registrations r
  join public.tournaments t on t.id = r.tournament_id
  join public.registration_checkins c on c.registration_id = r.id
  where r.tournament_id = _tournament_id
    and c.tournament_id is not distinct from r.tournament_id
    and r.player_id is not null
    and (
      t.is_public
      or public.is_org_member(t.organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    )
    and coalesce(public.tournament_player_fields(_tournament_id), '{}'::text[])
        && array['check_in_status', 'checked_in_time', 'check_in_method']::text[];
$$;

revoke all on function public.public_tournament_checkin_display(uuid) from public;
grant execute on function public.public_tournament_checkin_display(uuid) to anon, authenticated, service_role;

-- Down:
-- drop function if exists public.public_tournament_checkin_display(uuid);
-- (restore migration 20260833000000 constraint definition)
