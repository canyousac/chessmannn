-- Migration: 0022 - registration hardening & completion (Phase 2.6 / ADR-0027 §9)
-- Purpose: finish the Registration module — bulk CSV import, duplicate
--          resolution, reporting/analytics aggregates and the indexes those
--          paths need at 10,000 registrations per tournament.
--
-- Additive only. No table is redesigned, no existing function is dropped, and
-- no existing grant or policy changes.
--
-- SECURITY MODEL
--   * Every function is SECURITY INVOKER: it runs as the calling organizer and
--     the existing RLS policies on registrations / registration_forms stay the
--     authority. No `anon` grant is added anywhere in this file.
--   * Bulk import is one plpgsql call, therefore one transaction: either every
--     accepted row lands or none does, and each row is reported back.
--   * Duplicate resolution reuses organizer_review_registration for the status
--     change, so the transition table stays the single gate (Phase 2.5).
--   * Aggregates are recomputed from live rows, never from stored counters
--     (ADR-0003), and are returned pre-aggregated so the client never has to
--     read the registration table to draw a report.

-- ---------------------------------------------------------------------------
-- 1. Indexes for the 10,000-registration target
-- ---------------------------------------------------------------------------
-- The inbox always filters `deleted_at is null`, so the hot indexes are
-- partial: smaller, and usable for both the keyset page and the aggregate.

-- Trend + default inbox ordering (submitted_at desc, id desc keyset).
create index if not exists registrations_tournament_submitted_idx
  on public.registrations(tournament_id, submitted_at desc, id desc)
  where deleted_at is null;

-- Name search / alphabetical ordering inside one tournament.
create index if not exists registrations_tournament_name_idx
  on public.registrations(tournament_id, normalized_name)
  where deleted_at is null;

-- Source breakdown for analytics.
create index if not exists registrations_tournament_source_idx
  on public.registrations(tournament_id, source)
  where deleted_at is null;

-- Duplicate candidate probes during import: the scorer's cheap signals are
-- name, email and phone, scoped to the organization.
create index if not exists registrations_org_active_name_idx
  on public.registrations(organization_id, normalized_name)
  where deleted_at is null;
create index if not exists registrations_org_active_email_idx
  on public.registrations(organization_id, lower(email))
  where deleted_at is null and email is not null;
create index if not exists registrations_org_active_phone_idx
  on public.registrations(organization_id, phone)
  where deleted_at is null and phone is not null;

-- Waiting-list resolution reads form_id + sequence for live statuses only.
create index if not exists registrations_form_active_sequence_idx
  on public.registrations(form_id, sequence)
  where deleted_at is null;

-- ---------------------------------------------------------------------------
-- 2. Report / analytics aggregate
-- ---------------------------------------------------------------------------
-- One round trip returns everything src/lib/registration/reports.ts needs.
-- Counts are per status value (not bucketed), so the TypeScript engine keeps
-- ownership of how statuses roll up.

create or replace function public.organizer_registration_report(
  _tournament_id uuid,
  _days int default 30
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  days int := least(greatest(coalesce(_days, 30), 1), 365);
  capacity int;
  waitlist_enabled boolean;
  status_counts jsonb;
  source_counts jsonb;
  duplicate_counts jsonb;
  trend jsonb;
  total bigint := 0;
  reviewed bigint := 0;
  deleted bigint := 0;
begin
  select max(f.capacity), coalesce(bool_or(f.waitlist_enabled), true)
    into capacity, waitlist_enabled
  from public.registration_forms f
  where f.tournament_id = _tournament_id;

  select
    coalesce(jsonb_object_agg(t.status, t.n) filter (where t.status is not null), '{}'::jsonb),
    coalesce(sum(t.n), 0)
    into status_counts, total
  from (
    select r.status::text as status, count(*) as n
    from public.registrations r
    where r.tournament_id = _tournament_id and r.deleted_at is null
    group by r.status
  ) t;

  select coalesce(jsonb_object_agg(t.source, t.n) filter (where t.source is not null), '{}'::jsonb)
    into source_counts
  from (
    select r.source::text as source, count(*) as n
    from public.registrations r
    where r.tournament_id = _tournament_id and r.deleted_at is null
    group by r.source
  ) t;

  select coalesce(
           jsonb_object_agg(t.confidence, t.n) filter (where t.confidence is not null),
           '{}'::jsonb)
    into duplicate_counts
  from (
    select r.duplicate_confidence as confidence, count(*) as n
    from public.registrations r
    where r.tournament_id = _tournament_id
      and r.deleted_at is null
      and coalesce(r.duplicate_score, 0) > 0
      and r.duplicate_confidence is not null
      and r.duplicate_confidence <> 'none'
    group by r.duplicate_confidence
  ) t;

  select count(*) filter (where r.reviewed_at is not null)
    into reviewed
  from public.registrations r
  where r.tournament_id = _tournament_id and r.deleted_at is null;

  select count(*)
    into deleted
  from public.registrations r
  where r.tournament_id = _tournament_id and r.deleted_at is not null;

  -- Only the requested window is aggregated; gaps are filled client-side by
  -- buildTrendReport so the payload stays proportional to activity.
  select coalesce(jsonb_agg(t order by t ->> 'date'), '[]'::jsonb)
    into trend
  from (
    select jsonb_build_object(
             'date', to_char(date_trunc('day', r.submitted_at at time zone 'UTC'), 'YYYY-MM-DD'),
             'submitted', count(*),
             'approved', count(*) filter (where r.status in ('approved', 'checked_in'))
           ) as t
    from public.registrations r
    where r.tournament_id = _tournament_id
      and r.deleted_at is null
      and r.submitted_at >= (now() - make_interval(days => days))
    group by date_trunc('day', r.submitted_at at time zone 'UTC')
  ) days_agg;

  return jsonb_build_object(
    'capacity', capacity,
    'waitlist_enabled', waitlist_enabled,
    'status_counts', status_counts,
    'source_counts', source_counts,
    'duplicate_counts', duplicate_counts,
    'trend', trend,
    'total', total,
    'reviewed', reviewed,
    'deleted', deleted
  );
end;
$$;

revoke all on function public.organizer_registration_report(uuid, int) from public;
grant execute on function public.organizer_registration_report(uuid, int)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Duplicate candidate probe for import
-- ---------------------------------------------------------------------------
-- Returns only the projection columns the duplicate scorer consumes, for the
-- names / emails / phones an import actually contains. Never a full table read.

create or replace function public.organizer_duplicate_candidates(
  _tournament_id uuid,
  _names text[] default '{}',
  _emails text[] default '{}',
  _phones text[] default '{}',
  _limit int default 5000
)
returns table (
  id uuid,
  full_name text,
  normalized_name text,
  email text,
  phone text,
  dob date,
  rating int,
  federation text,
  external_id text,
  status public.registration_status
)
language sql
stable
security invoker
set search_path = public
as $$
  select r.id, r.full_name, r.normalized_name, r.email, r.phone, r.dob, r.rating,
         r.federation, r.external_id, r.status
  from public.registrations r
  where r.tournament_id = _tournament_id
    and r.deleted_at is null
    and (
      r.normalized_name = any (coalesce(_names, '{}'))
      or (r.email is not null and lower(r.email) = any (coalesce(_emails, '{}')))
      or (r.phone is not null and r.phone = any (coalesce(_phones, '{}')))
    )
  order by r.sequence
  limit least(greatest(coalesce(_limit, 5000), 1), 20000);
$$;

revoke all on function public.organizer_duplicate_candidates(uuid, text[], text[], text[], int) from public;
grant execute on function public.organizer_duplicate_candidates(uuid, text[], text[], text[], int)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Bulk import
-- ---------------------------------------------------------------------------
-- `_rows` is the already validated, already projected output of
-- src/lib/registration/import-csv.ts. SQL re-checks only what it owns: the form
-- exists, the caller may write to it, the payload is well formed, and capacity
-- decides pending vs waitlisted. One transaction, one audit event per row.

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
      replace(gen_random_uuid()::text, '-', '')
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

-- ---------------------------------------------------------------------------
-- 5. Duplicate resolution
-- ---------------------------------------------------------------------------
-- Actions mirror src/lib/registration/duplicate-resolution.ts. The status move
-- always goes through organizer_review_registration, so the transition table
-- remains the only gate. `keep_both` clears the cached duplicate projection
-- without touching status; the audit event keeps the history.

create or replace function public.organizer_resolve_duplicate(
  _registration_id uuid,
  _action text,
  _note text default null,
  _merge_into uuid default null,
  _merged_answers jsonb default null,
  _merged_full_name text default null,
  _merged_normalized_name text default null,
  _merged_email text default null,
  _merged_phone text default null,
  _merged_dob date default null,
  _merged_rating int default null,
  _merged_federation text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  r public.registrations%rowtype;
  target public.registrations%rowtype;
  review jsonb := '{}'::jsonb;
begin
  if _action not in ('approve_anyway', 'reject_duplicate', 'merge', 'keep_both') then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;

  select * into r from public.registrations where id = _registration_id;
  if not found or r.deleted_at is not null then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if _action = 'merge' then
    if _merge_into is null or _merge_into = r.id then
      raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
    end if;
    select * into target from public.registrations where id = _merge_into for update;
    if not found or target.deleted_at is not null then
      raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
    end if;
    if target.organization_id <> r.organization_id or target.form_id <> r.form_id then
      raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
    end if;

    -- Additive merge computed by planMergeAnswers; SQL only persists it.
    if _merged_answers is not null then
      if jsonb_typeof(_merged_answers) <> 'object' or pg_column_size(_merged_answers) > 65536 then
        raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
      end if;
      update public.registrations
         set answers = _merged_answers,
             full_name = coalesce(nullif(trim(coalesce(_merged_full_name, '')), ''), full_name),
             normalized_name = coalesce(
               nullif(trim(coalesce(_merged_normalized_name, '')), ''), normalized_name),
             email = coalesce(nullif(lower(trim(coalesce(_merged_email, ''))), ''), email),
             phone = coalesce(nullif(trim(coalesce(_merged_phone, '')), ''), phone),
             dob = coalesce(_merged_dob, dob),
             rating = coalesce(_merged_rating, rating),
             federation = coalesce(
               nullif(trim(coalesce(_merged_federation, '')), ''), federation),
             edit_count = target.edit_count + 1
       where id = target.id;

      insert into public.registration_events (
        registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
      ) values (
        target.id, target.organization_id, 'merged', target.status, target.status, auth.uid(),
        jsonb_build_object('merged_from', r.id)
      );
    end if;

    review := public.organizer_review_registration(
      r.id, 'cancelled'::public.registration_status,
      coalesce(nullif(trim(coalesce(_note, '')), ''), 'Merged into an earlier registration'),
      true);

  elsif _action = 'approve_anyway' then
    review := public.organizer_review_registration(
      r.id, 'approved'::public.registration_status, _note, true);

  elsif _action = 'reject_duplicate' then
    if coalesce(trim(coalesce(_note, '')), '') = '' then
      raise exception 'REGISTRATION_REASON_REQUIRED' using errcode = 'check_violation';
    end if;
    review := public.organizer_review_registration(
      r.id, 'rejected'::public.registration_status, _note, true);
  end if;

  -- Every resolution clears the flag: the duplicate has been dealt with.
  update public.registrations
     set duplicate_score = null, duplicate_confidence = null
   where id = r.id;

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
  ) values (
    r.id, r.organization_id, 'duplicate_resolved', r.status, r.status, auth.uid(),
    jsonb_strip_nulls(jsonb_build_object(
      'action', _action, 'note', _note, 'merged_into', _merge_into))
  );

  return jsonb_build_object(
    'registration_id', r.id,
    'action', _action,
    'merged_into', _merge_into,
    'review', review
  );
end;
$$;

revoke all on function public.organizer_resolve_duplicate(
  uuid, text, text, uuid, jsonb, text, text, text, text, date, int, text) from public;
grant execute on function public.organizer_resolve_duplicate(
  uuid, text, text, uuid, jsonb, text, text, text, text, date, int, text)
  to authenticated, service_role;

-- Down:
-- drop function if exists public.organizer_resolve_duplicate(uuid, text, text, uuid, jsonb, text, text, text, text, date, int, text);
-- drop function if exists public.organizer_import_registrations(uuid, jsonb, boolean);
-- drop function if exists public.organizer_duplicate_candidates(uuid, text[], text[], text[], int);
-- drop function if exists public.organizer_registration_report(uuid, int);
-- drop index if exists public.registrations_form_active_sequence_idx;
-- drop index if exists public.registrations_org_active_phone_idx;
-- drop index if exists public.registrations_org_active_email_idx;
-- drop index if exists public.registrations_org_active_name_idx;
-- drop index if exists public.registrations_tournament_source_idx;
-- drop index if exists public.registrations_tournament_name_idx;
-- drop index if exists public.registrations_tournament_submitted_idx;