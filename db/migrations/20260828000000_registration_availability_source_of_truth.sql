-- Migration: registration availability is owned by the Registration Module.
--
-- ROOT CAUSE
--   public_submit_registration (and the TS view decorator) rejected every
--   submission whose tournament was 'finished', even when the organizer had an
--   explicitly published registration form with seats available. The public
--   page therefore showed "Registration is unavailable for this tournament."
--   while the admin Registration Center showed the toggle ON.
--
-- DECISION
--   'archived' stays a hard stop (frozen data). 'finished' blocks only when the
--   form is not published, so the Registration Module's open/closed state is
--   the single authoritative control. Mirrors
--   src/lib/registration/availability.ts. No schema change.

create or replace function public.public_submit_registration(
  _token text,
  _answers jsonb,
  _full_name text,
  _normalized_name text,
  _email text default null,
  _phone text default null,
  _dob date default null,
  _rating int default null,
  _federation text default null,
  _duplicate_report jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  f public.registration_forms%rowtype;
  t public.tournaments%rowtype;
  ev public.events%rowtype;
  consumed int;
  waiting int;
  recent int;
  next_status public.registration_status;
  reg public.registrations%rowtype;
begin
  select * into f from public.registration_forms where public_token = _token;
  if not found or f.status = 'draft' then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if f.status = 'closed' then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'check_violation';
  end if;
  if f.opens_at is not null and now() < f.opens_at then
    raise exception 'REGISTRATION_NOT_OPEN' using errcode = 'check_violation';
  end if;
  if f.closes_at is not null and now() > f.closes_at then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'check_violation';
  end if;

  if f.tournament_id is not null then
    select * into t from public.tournaments where id = f.tournament_id;
    -- Phase vs. registration: an archived tournament is a hard stop; a
    -- finished tournament only blocks when the organizer has NOT published the
    -- registration form. The Registration Module is the authoritative switch.
    if found and (
      t.status = 'archived'
      or (t.status = 'finished' and f.status <> 'published')
    ) then
      raise exception 'REGISTRATION_UNAVAILABLE' using errcode = 'check_violation';
    end if;
  end if;
  if coalesce(f.event_id, t.event_id) is not null then
    select * into ev from public.events where id = coalesce(f.event_id, t.event_id);
    if found and ev.status = 'archived' then
      raise exception 'REGISTRATION_UNAVAILABLE' using errcode = 'check_violation';
    end if;
  end if;

  if coalesce(trim(_full_name), '') = '' then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(_answers) <> 'object' or pg_column_size(_answers) > 65536 then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;

  -- Best-effort abuse guard: identical contact details cannot flood one form.
  select count(*) into recent
  from public.registrations r
  where r.form_id = f.id
    and r.submitted_at > now() - interval '10 minutes'
    and (
      (_email is not null and lower(r.email) = lower(_email))
      or (_phone is not null and r.phone = _phone)
      or r.normalized_name = _normalized_name
    );
  if recent >= 3 then
    raise exception 'REGISTRATION_RATE_LIMITED' using errcode = 'too_many_connections';
  end if;

  -- Capacity is resolved here, from live counts, so the decision cannot be
  -- forged by a client. Mirrors src/lib/registration/capacity.ts.
  select
    count(*) filter (where r.status in ('pending', 'payment_pending', 'approved', 'checked_in')),
    count(*) filter (where r.status = 'waitlisted')
  into consumed, waiting
  from public.registrations r
  where r.form_id = f.id;

  if f.capacity is null or consumed < f.capacity then
    next_status := 'pending';
  elsif f.waitlist_enabled then
    next_status := 'waitlisted';
  else
    raise exception 'REGISTRATION_FULL' using errcode = 'check_violation';
  end if;

  insert into public.registrations (
    organization_id, form_id, form_version, tournament_id, event_id,
    status, source, full_name, normalized_name, email, phone, dob, rating,
    federation, answers, public_token
  ) values (
    f.organization_id, f.id, f.version, f.tournament_id, coalesce(f.event_id, t.event_id),
    next_status, 'public', trim(_full_name), _normalized_name,
    nullif(lower(trim(coalesce(_email, ''))), ''), nullif(trim(coalesce(_phone, '')), ''),
    _dob, _rating, nullif(trim(coalesce(_federation, '')), ''), _answers,
    public.generate_public_token()
  )
  returning * into reg;

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, payload
  ) values (
    reg.id, f.organization_id, 'submitted', null, next_status,
    jsonb_build_object('source', 'public', 'form_version', f.version)
  );

  if _duplicate_report is not null
     and jsonb_typeof(_duplicate_report) = 'object'
     and coalesce(jsonb_array_length(_duplicate_report -> 'matches'), 0) > 0 then
    insert into public.registration_events (
      registration_id, organization_id, event_type, from_status, to_status, payload
    ) values (
      reg.id, f.organization_id, 'duplicate_detected', next_status, next_status, _duplicate_report
    );
  end if;

  return jsonb_build_object(
    'registration_id', reg.id,
    'public_token', reg.public_token,
    'status', reg.status,
    'sequence', reg.sequence,
    'reference', upper(substr(reg.public_token, 1, 8)),
    'waitlist_position', case when reg.status = 'waitlisted' then waiting + 1 else null end
  );
end;
$$;

revoke all on function public.public_submit_registration(
  text, jsonb, text, text, text, text, date, int, text, jsonb) from public;
grant execute on function public.public_submit_registration(
  text, jsonb, text, text, text, text, date, int, text, jsonb)
  to anon, authenticated, service_role;

-- Down:
-- drop function if exists public.public_submit_registration(text, jsonb, text, text, text, text, date, int, text, jsonb);

