-- Migration: make the status page's venue EXACTLY the landing page's venue.
--
-- The public registration landing page derives its location from, in order:
--   1. the registration branding "location" override,
--   2. the form venue,
--   3. the event venue,
-- and its second line is strictly the event's "city, country". It never uses a
-- tournament venue or a stored maps URL. This projection now follows the same
-- precedence so both pages point at the same place. Supersedes 20260870000000;
-- the register_path work is preserved verbatim below.
--
-- Previous header:
-- Migration: return the registration's OWN public registration path with the
-- participant status payload, so the mobile confirmation page can offer
-- "+ Register another player" without guessing a slug.
--
-- Read-only projection change. No new table, no new column, no new flow. The
-- path is resolved from the registration's real form (`registration_forms.
-- public_token`) or, for an event-level parent registration, from the parent
-- event slug the public event form already uses.
--
-- Supersedes 20260869000000 (which aligned the venue with the landing page);
-- that alignment is preserved verbatim below.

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
  v_register_path text;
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
    case when has_event then nullif(trim(coalesce(e.venue, '')), '') end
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

  -- The landing page shows only "city, country" under the venue name.
  v_address := v_city;

  -- No stored maps URL: the landing page builds a "venue, city" Maps search and
  -- the client builds the identical link, so both buttons open the same place.
  v_maps := null;

  -- The real registration entry point for this registration: the event-level
  -- public form for an event parent row, otherwise the form's own public token.
  if r.tournament_id is null and r.event_id is not null then
    select '/register/event/' || ev.slug into v_register_path
    from public.events ev
    where ev.id = r.event_id;
  end if;

  if v_register_path is null and nullif(trim(coalesce(frm.public_token, '')), '') is not null then
    v_register_path := '/register/' || frm.public_token;
  end if;

  if v_register_path is null and has_event then
    v_register_path := '/register/event/' || e.slug;
  end if;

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
    'register_path', v_register_path,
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
