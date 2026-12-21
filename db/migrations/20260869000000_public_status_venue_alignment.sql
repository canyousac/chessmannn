-- Migration: align the participant status venue with the PUBLIC REGISTRATION
-- LANDING PAGE location.
--
-- Read-only projection change. No new column, no new table, no new location
-- source, no change to registration or payment logic.
--
-- The landing page (src/lib/registration/publicLandingTarget.ts) resolves the
-- location as:
--     venue = branding.details.location  ??  form.venue  ??  event.venue
--     city  = [event.city, event.country] joined
-- and the maps link is a search over "venue, city" when the organizer has not
-- stored an explicit maps URL.
--
-- `public_registration_status` previously used a DIFFERENT order
-- (tournament.venue -> event.venue -> form.venue), ignored the branding
-- override and the city/country line, and never resolved the parent event for
-- an EVENT registration that has no tournament (event with zero tournaments).
-- That is why the confirmation page could show no venue at all, or a different
-- one than the landing page. This aligns the two on the same data.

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
  v_brand_location text;
  v_city text;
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

  -- The parent event: through the tournament when there is one, otherwise
  -- straight off the form. An event form with zero tournaments still resolves.
  if has_tournament and t.event_id is not null then
    select * into e from public.events where id = t.event_id;
    has_event := found;
  elsif frm.event_id is not null then
    select * into e from public.events where id = frm.event_id;
    has_event := found;
  end if;

  select * into org from public.organizations where id = r.organization_id;
  has_org := found;

  -- Same precedence as the public landing page: the form's branding override,
  -- then the form's own venue, then the event's venue (tournament venue last,
  -- as a legacy safety net only).
  v_brand_location := coalesce(
    nullif(trim(coalesce(frm.registration_branding -> 'details' ->> 'location', '')), ''),
    case
      when has_event
        then nullif(trim(coalesce(e.registration_branding -> 'details' ->> 'location', '')), '')
    end
  );

  v_name := coalesce(
    v_brand_location,
    nullif(trim(coalesce(frm.venue, '')), ''),
    case when has_event then nullif(trim(coalesce(e.venue, '')), '') end,
    case when has_tournament then nullif(trim(coalesce(t.venue, '')), '') end
  );

  -- The landing page's second line: city, country.
  v_city := case
    when has_event then nullif(
      trim(both ', ' from concat_ws(', ',
        nullif(trim(coalesce(e.city, '')), ''),
        nullif(trim(coalesce(e.country, '')), '')
      )),
      ''
    )
  end;

  v_address := coalesce(
    v_city,
    case when has_tournament then nullif(trim(coalesce(t.venue_address, '')), '') end,
    case when has_event then nullif(trim(coalesce(e.venue_address, '')), '') end
  );

  -- An explicit maps URL wins; otherwise the client builds the same
  -- "venue, city" Maps search the landing page uses.
  v_maps := coalesce(
    case when has_tournament then nullif(trim(coalesce(t.venue_maps_url, '')), '') end,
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
      'has_proof', pay.screenshot_path is not null,
      'method', pay.method,
      'provider', pay.provider
    ) else null end
  );
end;
$$;

revoke all on function public.public_registration_status(text) from public;
grant execute on function public.public_registration_status(text) to anon, authenticated, service_role;
