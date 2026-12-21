-- Phase 6.3 P1 #1 — expose the payment METHOD/PROVIDER on the participant
-- status payload.
--
-- Purely additive: the payload keeps every existing key and every existing
-- value. The participant status page needs to know whether the payment is a
-- hosted-gateway payment (Cashfree) or a manual one (qr_upi / bank transfer),
-- because the manual wording ("Awaiting proof", "no screenshot has been
-- uploaded yet") is wrong for a gateway payer.
--
-- Nothing about payment status, state machine, webhooks or verification
-- changes here. This is a read-only projection.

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
      'has_proof', pay.screenshot_path is not null,
      -- Phase 6.3 P1 #1 — wording inputs only. No PII, no provider secrets.
      'method', pay.method,
      'provider', pay.provider
    ) else null end
  );
end;
$$;

revoke all on function public.public_registration_status(text) from public;
grant execute on function public.public_registration_status(text) to anon, authenticated, service_role;
