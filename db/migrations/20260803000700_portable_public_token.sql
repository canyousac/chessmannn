-- Migration: 0021 - portable public token generation (Phase 2 regression fix)
--
-- ROOT CAUSE
--   `encode(gen_random_bytes(16), 'hex')` requires the pgcrypto extension.
--   pgcrypto is NOT enabled in this project (and on Supabase it is installed in
--   the `extensions` schema, which is not on the `search_path = public` used by
--   our SECURITY DEFINER functions). Every anonymous registration submission
--   therefore failed with:
--     function gen_random_bytes(integer) does not exist
--
-- DECISION
--   pgcrypto is not required. The only need is an unguessable public token, and
--   `gen_random_uuid()` is built into PostgreSQL 13+ core (pgcrypto-free) and
--   uses the same CSPRNG. 32 hex characters / 122 bits of entropy, which
--   satisfies both length constraints already in place:
--     registration_forms.public_token  16..64
--     registrations.public_token       24..64
--
--   No new database dependency is introduced.

-- ---------------------------------------------------------------------------
-- 1. Portable token generator
-- ---------------------------------------------------------------------------

create or replace function public.generate_public_token()
returns text
language sql
volatile
set search_path = public
as $fn$
  select replace(gen_random_uuid()::text, '-', '');
$fn$;

comment on function public.generate_public_token() is
  'Portable unguessable token (32 hex chars) built on core gen_random_uuid(); no pgcrypto dependency.';

revoke all on function public.generate_public_token() from public;
grant execute on function public.generate_public_token() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Column defaults no longer depend on pgcrypto
-- ---------------------------------------------------------------------------

alter table public.registration_forms
  alter column public_token set default public.generate_public_token();

-- ---------------------------------------------------------------------------
-- 3. Recreate the two writers that generated tokens inline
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
    if found and t.status in ('finished', 'archived') then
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

-- ---------------------------------------------------------------------------
-- 3b. Bulk import writer
-- ---------------------------------------------------------------------------

create or replace function public.organizer_import_registrations(
  _form_id uuid,
  _rows jsonb,
  _respect_capacity boolean default true
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  f public.registration_forms%rowtype;
  row_count int;
  item jsonb;
  consumed int;
  waitlisted_count int;
  remaining int;
  target public.registration_status;
  new_id uuid;
  imported int := 0;
  waitlisted int := 0;
  results jsonb := '[]'::jsonb;
  full_name text;
begin
  if jsonb_typeof(_rows) <> 'array' then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;

  row_count := jsonb_array_length(_rows);
  if row_count = 0 then
    return jsonb_build_object('imported', 0, 'waitlisted', 0, 'rows', '[]'::jsonb);
  end if;
  if row_count > 10000 then
    raise exception 'REGISTRATION_IMPORT_TOO_LARGE' using errcode = 'check_violation';
  end if;

  select * into f from public.registration_forms where id = _form_id;
  if not found then
    raise exception 'REGISTRATION_FORM_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  -- Live counts, taken once; the loop keeps them in step locally.
  select
    count(*) filter (where r.status in ('pending', 'payment_pending', 'approved', 'checked_in')),
    count(*) filter (where r.status = 'waitlisted')
    into consumed, waitlisted_count
  from public.registrations r
  where r.form_id = f.id and r.deleted_at is null;

  for item in select value from jsonb_array_elements(_rows) loop
    full_name := trim(coalesce(item ->> 'full_name', ''));
    if full_name = '' or jsonb_typeof(coalesce(item -> 'answers', 'null'::jsonb)) <> 'object' then
      raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
    end if;

    remaining := case when f.capacity is null then null else f.capacity - consumed end;
    if _respect_capacity and remaining is not null and remaining <= 0 then
      if not f.waitlist_enabled then
        raise exception 'REGISTRATION_CAPACITY_FULL' using errcode = 'check_violation';
      end if;
      target := 'waitlisted';
    else
      target := 'pending';
    end if;

    insert into public.registrations (
      organization_id, form_id, form_version, tournament_id, event_id,
      status, source, full_name, normalized_name, email, phone, dob, rating,
      federation, external_id, answers, public_token
    ) values (
      f.organization_id, f.id, f.version, f.tournament_id, f.event_id,
      target, 'import', full_name,
      coalesce(nullif(item ->> 'normalized_name', ''), lower(full_name)),
      nullif(lower(trim(coalesce(item ->> 'email', ''))), ''),
      nullif(trim(coalesce(item ->> 'phone', '')), ''),
      nullif(item ->> 'dob', '')::date,
      nullif(item ->> 'rating', '')::int,
      nullif(trim(coalesce(item ->> 'federation', '')), ''),
      nullif(trim(coalesce(item ->> 'external_id', '')), ''),
      item -> 'answers',
      public.generate_public_token()
    )
    returning id into new_id;

    insert into public.registration_events (
      registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
    ) values (
      new_id, f.organization_id, 'imported', null, target, auth.uid(),
      jsonb_strip_nulls(jsonb_build_object(
        'source', 'import',
        'line', item -> 'line',
        'form_version', f.version
      ))
    );

    -- Duplicate report carried over from the preview, so the inbox shows the
    -- same flag the organizer already saw. The Phase 2.5 trigger projects it.
    if jsonb_typeof(coalesce(item -> 'duplicate', 'null'::jsonb)) = 'object' then
      insert into public.registration_events (
        registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
      ) values (
        new_id, f.organization_id, 'duplicate_detected', null, target, auth.uid(),
        item -> 'duplicate'
      );
    end if;

    if target = 'waitlisted' then
      waitlisted_count := waitlisted_count + 1;
      waitlisted := waitlisted + 1;
    else
      consumed := consumed + 1;
    end if;
    imported := imported + 1;
    results := results || jsonb_build_object(
      'line', item -> 'line', 'registration_id', new_id, 'status', target);
  end loop;

  return jsonb_build_object('imported', imported, 'waitlisted', waitlisted, 'rows', results);
end;
$$;

revoke all on function public.organizer_import_registrations(uuid, jsonb, boolean) from public;
grant execute on function public.organizer_import_registrations(uuid, jsonb, boolean)
  to authenticated, service_role;

-- Down:
-- (restore prior definitions from 20260803000500 / 20260803000600)
-- alter table public.registration_forms
--   alter column public_token set default encode(gen_random_bytes(16), 'hex');
-- drop function if exists public.generate_public_token();
