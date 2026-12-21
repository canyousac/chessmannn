-- Migration: venue details (name / address / Google Maps URL)
--
-- Purely additive. Adds an optional address + maps link next to the existing
-- `venue` name on both events and tournaments, and surfaces the resolved venue
-- (section override, else inherited from the event) plus the registrant's own
-- name on the public registration status payload so the confirmation ticket can
-- render them. Nothing existing changes shape: every new field is nullable and
-- every new JSON key is additive.

alter table public.events
  add column if not exists venue_address text,
  add column if not exists venue_maps_url text;

alter table public.tournaments
  add column if not exists venue_address text,
  add column if not exists venue_maps_url text;

-- ---------------------------------------------------------------------------
-- public_registration_status — additive keys: player_name, venue
-- ---------------------------------------------------------------------------

create or replace function public.public_registration_status(_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.registrations%rowtype;
  frm public.registration_forms%rowtype;
  pay public.registration_payments%rowtype;
  has_payment boolean;
  t public.tournaments%rowtype;
  e public.events%rowtype;
  has_tournament boolean := false;
  has_event boolean := false;
  v_name text;
  v_address text;
  v_maps text;
begin
  if _token is null or char_length(_token) < 24 or char_length(_token) > 64 then
    return null;
  end if;

  select * into r from public.registrations where public_token = _token;
  if not found or r.deleted_at is not null then
    return null;
  end if;

  select * into frm from public.registration_forms where id = r.form_id;
  select * into pay from public.registration_payments where registration_id = r.id;
  has_payment := found;

  select * into t from public.tournaments where id = r.tournament_id;
  has_tournament := found;

  if has_tournament and t.event_id is not null then
    select * into e from public.events where id = t.event_id;
    has_event := found;
  end if;

  -- Section override first, then the parent event, then the form's own venue.
  v_name := coalesce(
    nullif(trim(coalesce(t.venue, '')), ''),
    case when has_event then nullif(trim(coalesce(e.venue, '')), '') end,
    nullif(trim(coalesce(frm.venue, '')), '')
  );
  v_address := coalesce(
    nullif(trim(coalesce(t.venue_address, '')), ''),
    case when has_event then nullif(trim(coalesce(e.venue_address, '')), '') end
  );
  v_maps := coalesce(
    nullif(trim(coalesce(t.venue_maps_url, '')), ''),
    case when has_event then nullif(trim(coalesce(e.venue_maps_url, '')), '') end
  );

  return jsonb_build_object(
    'status', r.status,
    'approval_mode', coalesce(frm.approval_mode, 'manual'),
    'registration_number', r.registration_number,
    'tournament_name', case when has_tournament then t.name else null end,
    'player_name', nullif(trim(coalesce(r.full_name, '')), ''),
    'venue', case when v_name is null then null else jsonb_build_object(
      'name', v_name,
      'address', v_address,
      'maps_url', v_maps
    ) end,
    'submitted_at', r.submitted_at,
    'payment', case when has_payment then jsonb_build_object(
      'status', pay.status,
      'has_proof', pay.screenshot_path is not null
    ) else null end
  );
end;
$$;

revoke all on function public.public_registration_status(text) from public;
grant execute on function public.public_registration_status(text) to anon, authenticated, service_role;

-- Down:
-- alter table public.tournaments drop column if exists venue_maps_url, drop column if exists venue_address;
-- alter table public.events drop column if exists venue_maps_url, drop column if exists venue_address;
-- (restore public_registration_status from 20260804000100_registration_confirmation.sql)
