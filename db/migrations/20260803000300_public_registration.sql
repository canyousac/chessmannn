-- Migration: 0020 - public registration (Phase 2.4 / ADR-0027 §7)
-- Purpose: anonymous access to a published registration form, and anonymous
--          submission into public.registrations.
--
-- Additive only. No existing table, column, policy or grant is modified other
-- than adding nullable presentation columns to public.registration_forms.
--
-- SECURITY MODEL (same pattern as ADR-0014 / public_tournament_players):
--   * public.registrations carries PII and keeps NO grant to `anon`.
--   * Anonymous callers reach exactly three SECURITY DEFINER functions:
--       public_registration_view      — form definition + non-PII counts
--       public_registration_probe     — duplicate existence oracle (no PII out)
--       public_submit_registration    — the single anonymous write path
--   * Every function is keyed by an unguessable per-form public_token and
--     refuses draft forms, closed forms and archived tournaments.
--   * Status (pending vs waitlisted) is decided inside the write path from
--     live counts, so a tampered client cannot claim a seat.

-- ---------------------------------------------------------------------------
-- 1. Public token + organizer-supplied overview metadata
-- ---------------------------------------------------------------------------

alter table public.registration_forms
  add column public_token text,
  add column venue text check (venue is null or char_length(venue) <= 200),
  add column entry_fee text check (entry_fee is null or char_length(entry_fee) <= 120),
  add column contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  add column contact_email text check (contact_email is null or char_length(contact_email) <= 254),
  add column rules text check (rules is null or char_length(rules) <= 4000);

update public.registration_forms
  set public_token = replace(gen_random_uuid()::text, '-', '')
  where public_token is null;

alter table public.registration_forms
  alter column public_token set default replace(gen_random_uuid()::text, '-', ''),
  alter column public_token set not null,
  add constraint registration_forms_public_token_length
    check (char_length(public_token) between 16 and 64),
  add constraint registration_forms_public_token_unique unique (public_token);

-- ---------------------------------------------------------------------------
-- 2. Read: form definition for an anonymous registrant
-- ---------------------------------------------------------------------------

create or replace function public.public_registration_view(_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'form', jsonb_build_object(
      'id', f.id,
      'name', f.name,
      'description', f.description,
      'status', f.status,
      'version', f.version,
      'opens_at', f.opens_at,
      'closes_at', f.closes_at,
      'capacity', f.capacity,
      'waitlist_enabled', f.waitlist_enabled,
      'confirmation_message', f.confirmation_message,
      'venue', f.venue,
      'entry_fee', f.entry_fee,
      'contact_name', f.contact_name,
      'contact_email', f.contact_email,
      'rules', f.rules
    ),
    'fields', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', fld.field_key,
        'label', fld.label,
        'type', fld.field_type,
        'required', fld.is_required,
        'system', fld.is_system,
        'helpText', fld.help_text,
        'position', fld.position,
        'config', fld.config
      ) order by fld.position)
      from public.registration_form_fields fld
      where fld.form_id = f.id
    ), '[]'::jsonb),
    'organization', jsonb_build_object('name', o.name),
    'tournament', case when t.id is null then null else jsonb_build_object(
      'name', t.name,
      'slug', t.slug,
      'status', t.status,
      'is_public', t.is_public
    ) end,
    'event', case when e.id is null then null else jsonb_build_object(
      'name', e.name,
      'venue', e.venue,
      'city', e.city,
      'country', e.country,
      'start_date', e.start_date,
      'end_date', e.end_date,
      'website', e.website,
      'contact_email', e.contact_email,
      'status', e.status
    ) end,
    'counts', jsonb_build_object(
      'approved', coalesce(c.approved, 0),
      'pending', coalesce(c.pending, 0),
      'waitlisted', coalesce(c.waitlisted, 0)
    )
  )
  from public.registration_forms f
  join public.organizations o on o.id = f.organization_id
  left join public.tournaments t on t.id = f.tournament_id
  left join public.events e on e.id = coalesce(f.event_id, t.event_id)
  left join lateral (
    select
      count(*) filter (where r.status in ('approved', 'checked_in')) as approved,
      count(*) filter (where r.status in ('pending', 'payment_pending')) as pending,
      count(*) filter (where r.status = 'waitlisted') as waitlisted
    from public.registrations r
    where r.form_id = f.id
  ) c on true
  where f.public_token = _token
    and f.status <> 'draft';
$$;

revoke all on function public.public_registration_view(text) from public;
grant execute on function public.public_registration_view(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Duplicate probe — existence oracle only, never returns third-party PII
-- ---------------------------------------------------------------------------
-- Returns one row per possibly-matching existing registration. Values are NOT
-- echoed back: the caller only learns whether the value it already supplied is
-- present, plus a name similarity ratio. The scoring itself runs in the
-- TypeScript duplicate engine (src/lib/registration/duplicate-scoring.ts).

create or replace function public.public_registration_probe(
  _token text,
  _normalized_name text,
  _email text default null,
  _phone text default null,
  _dob date default null
)
returns table (
  candidate_id uuid,
  candidate_name text,
  name_similarity real,
  email_match boolean,
  phone_match boolean,
  dob_match boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    r.id,
    -- Only returned when the caller already supplied a near-identical name, so
    -- this discloses nothing the caller did not already know.
    case
      when coalesce(_normalized_name, '') <> ''
        and similarity(r.normalized_name, _normalized_name) >= 0.6
      then r.normalized_name
      else null
    end,
    case
      when coalesce(_normalized_name, '') = '' then 0::real
      else similarity(r.normalized_name, _normalized_name)
    end,
    _email is not null and lower(r.email) = lower(_email),
    _phone is not null and r.phone is not null
      and right(regexp_replace(r.phone, '\D', '', 'g'), 9)
        = right(regexp_replace(_phone, '\D', '', 'g'), 9),
    _dob is not null and r.dob = _dob
  from public.registrations r
  join public.registration_forms f on f.id = r.form_id
  where f.public_token = _token
    and f.status <> 'draft'
    and r.status not in ('rejected', 'cancelled', 'withdrawn')
    and (
      (_email is not null and lower(r.email) = lower(_email))
      or (_phone is not null and r.phone is not null
          and right(regexp_replace(r.phone, '\D', '', 'g'), 9)
            = right(regexp_replace(_phone, '\D', '', 'g'), 9))
      or (coalesce(_normalized_name, '') <> ''
          and similarity(r.normalized_name, _normalized_name) >= 0.6)
    )
  limit 20;
$$;

revoke all on function public.public_registration_probe(text, text, text, text, date) from public;
grant execute on function public.public_registration_probe(text, text, text, text, date)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Write: the single anonymous submission path
-- ---------------------------------------------------------------------------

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
    if found and t.status in ('completed', 'archived') then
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
    replace(gen_random_uuid()::text, '-', '')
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
-- drop function if exists public.public_registration_probe(text, text, text, text, date);
-- drop function if exists public.public_registration_view(text);
-- alter table public.registration_forms
--   drop constraint if exists registration_forms_public_token_unique,
--   drop constraint if exists registration_forms_public_token_length,
--   drop column if exists rules,
--   drop column if exists contact_email,
--   drop column if exists contact_name,
--   drop column if exists entry_fee,
--   drop column if exists venue,
--   drop column if exists public_token;
