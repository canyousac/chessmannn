-- Migration: organizer brand on the pass + richer public notification context.
--
-- Purely additive. Two SECURITY DEFINER functions are replaced with versions
-- that return extra JSON keys; no table, column, policy or grant changes.
--
--   1. public_registration_status  -> adds `organization` { name, logo_url }
--      so the confirmation ticket can show the academy/club logo instead of the
--      generated initial.
--   2. public_registration_notification_context -> adds the registrant's own
--      contact details and the organization / tournament names, so the payment
--      step can publish `registration.submitted` for paid tournaments (the
--      caller only ever has the unguessable registration token).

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
  org public.organizations%rowtype;
  has_tournament boolean := false;
  has_event boolean := false;
  has_org boolean := false;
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

  select * into org from public.organizations where id = r.organization_id;
  has_org := found;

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
    'organization', case when has_org then jsonb_build_object(
      'name', org.name,
      'logo_url', org.logo_url
    ) else null end,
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

create or replace function public.public_registration_notification_context(_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.registrations%rowtype;
  t public.tournaments%rowtype;
  org public.organizations%rowtype;
  has_tournament boolean := false;
  has_org boolean := false;
begin
  if _token is null or char_length(_token) < 24 or char_length(_token) > 64 then
    return null;
  end if;

  select * into r from public.registrations where public_token = _token;
  if not found or r.deleted_at is not null then
    return null;
  end if;

  select * into t from public.tournaments where id = r.tournament_id;
  has_tournament := found;

  select * into org from public.organizations where id = r.organization_id;
  has_org := found;

  return jsonb_build_object(
    'registration_id', r.id,
    'organization_id', r.organization_id,
    'organization_name', case when has_org then org.name else null end,
    'tournament_id', r.tournament_id,
    'tournament_name', case when has_tournament then t.name else null end,
    'registration_number', r.registration_number,
    'status', r.status,
    'full_name', r.full_name,
    'email', r.email,
    'phone', r.phone,
    'submitted_at', r.submitted_at
  );
end;
$$;

revoke all on function public.public_registration_notification_context(text) from public;
grant execute on function public.public_registration_notification_context(text)
  to anon, authenticated, service_role;

-- Down: restore both functions from
--   db/migrations/20260819000000_venue_details.sql and
--   db/migrations/20260815000000_notification_event_context.sql
