-- Registration closes automatically with its tournament/event.
--
-- Effective availability: open only while the form is published, before its
-- own closes_at, and the linked tournament (finished/archived) or event
-- (completed/archived) is still active. Supersedes the earlier rule that let a
-- published form stay open on a finished tournament. Mirrors
-- src/lib/registration/availability.ts. Existing registrations are untouched;
-- only new submissions are refused.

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
    if found and t.status in ('finished', 'archived') then
      raise exception 'REGISTRATION_CLOSED' using errcode = 'check_violation';
    end if;
  end if;
  if coalesce(f.event_id, t.event_id) is not null then
    select * into ev from public.events where id = coalesce(f.event_id, t.event_id);
    if found and ev.status in ('completed', 'archived') then
      raise exception 'REGISTRATION_CLOSED' using errcode = 'check_violation';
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


create or replace function public.public_submit_event_registration(
  _slug text,
  _tournament_ids uuid[],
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
  ev public.events%rowtype;
  f public.registration_forms%rowtype;
  t public.tournaments%rowtype;
  parent public.registrations%rowtype;
  child public.registrations%rowtype;
  tid uuid;
  wanted uuid[];
  configured uuid[];
  consumed int;
  waiting int;
  recent int;
  child_status public.registration_status;
  selection_mode text;
  minimum_selections int;
  maximum_selections int;
  entries jsonb := '[]'::jsonb;
  waitlisted_count int := 0;
  event_tournament_count int;
begin
  select * into ev from public.events where slug = _slug;
  if not found or ev.status = 'draft' then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if ev.status in ('completed', 'archived') then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'check_violation';
  end if;

  select * into f
  from public.registration_forms
  where event_id = ev.id and tournament_id is null and status = 'published'
  order by created_at
  limit 1;
  if not found then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if f.opens_at is not null and now() < f.opens_at then
    raise exception 'REGISTRATION_NOT_OPEN' using errcode = 'check_violation';
  end if;
  if f.closes_at is not null and now() > f.closes_at then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'check_violation';
  end if;

  if coalesce(trim(_full_name), '') = '' then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(_answers) <> 'object' or pg_column_size(_answers) > 65536 then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;

  select count(*) into event_tournament_count
  from public.tournaments
  where event_id = ev.id;

  select coalesce(array_agg(distinct x), '{}'::uuid[]) into wanted
  from unnest(coalesce(_tournament_ids, '{}'::uuid[])) as x
  where x is not null;

  if array_length(wanted, 1) is null then
    -- Details-only submission: allowed only while the event has no tournaments.
    if event_tournament_count > 0 then
      raise exception 'REGISTRATION_NO_TOURNAMENT_SELECTED' using errcode = 'check_violation';
    end if;
  else
    if event_tournament_count = 0 then
      raise exception 'REGISTRATION_TOURNAMENT_INELIGIBLE' using errcode = 'check_violation';
    end if;
    if array_length(wanted, 1) > 20 then
      raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
    end if;

    selection_mode := coalesce(f.tournament_selection ->> 'mode', 'multiple');
    minimum_selections := greatest(
      1,
      case
        when coalesce(f.tournament_selection ->> 'minSelections', '') ~ '^[0-9]+$'
          then (f.tournament_selection ->> 'minSelections')::int
        else 1
      end
    );
    maximum_selections := case
      when selection_mode = 'single' then 1
      when coalesce(f.tournament_selection ->> 'maxSelections', '') ~ '^[0-9]+$'
        then greatest(1, (f.tournament_selection ->> 'maxSelections')::int)
      else null
    end;
    if maximum_selections is not null then
      minimum_selections := least(minimum_selections, maximum_selections);
    end if;

    if selection_mode = 'single' and array_length(wanted, 1) <> 1 then
      raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
    end if;
    if array_length(wanted, 1) < minimum_selections
       or (maximum_selections is not null and array_length(wanted, 1) > maximum_selections) then
      raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
    end if;

    select coalesce(array_agg(value::uuid), '{}'::uuid[]) into configured
    from jsonb_array_elements_text(
      case
        when jsonb_typeof(f.tournament_selection -> 'tournamentIds') = 'array'
          then f.tournament_selection -> 'tournamentIds'
        else '[]'::jsonb
      end
    );

    foreach tid in array wanted loop
      select * into t from public.tournaments where id = tid;
      if not found or t.event_id is distinct from ev.id then
        raise exception 'REGISTRATION_TOURNAMENT_INELIGIBLE' using errcode = 'check_violation';
      end if;
      if array_length(configured, 1) is not null and not (tid = any(configured)) then
        raise exception 'REGISTRATION_TOURNAMENT_INELIGIBLE' using errcode = 'check_violation';
      end if;
    end loop;
  end if;

  select count(*) into recent
  from public.registrations r
  where r.event_id = ev.id
    and r.parent_registration_id is null
    and r.submitted_at > now() - interval '10 minutes'
    and (
      (_email is not null and lower(r.email) = lower(_email))
      or (_phone is not null and r.phone = _phone)
      or r.normalized_name = _normalized_name
    );
  if recent >= 6 then
    raise exception 'REGISTRATION_RATE_LIMITED' using errcode = 'too_many_connections';
  end if;

  insert into public.registrations (
    organization_id, form_id, form_version, tournament_id, event_id,
    status, source, full_name, normalized_name, email, phone, dob, rating,
    federation, answers, public_token
  ) values (
    f.organization_id, f.id, f.version, null, ev.id,
    'pending', 'public', trim(_full_name), _normalized_name,
    nullif(lower(trim(coalesce(_email, ''))), ''), nullif(trim(coalesce(_phone, '')), ''),
    _dob, _rating, nullif(trim(coalesce(_federation, '')), ''), _answers,
    public.generate_public_token()
  )
  returning * into parent;

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, payload
  ) values (
    parent.id, f.organization_id, 'submitted', null, 'pending',
    jsonb_build_object(
      'source', 'public',
      'scope', 'event',
      'form_version', f.version,
      'tournament_count', coalesce(array_length(wanted, 1), 0)
    )
  );

  foreach tid in array coalesce(wanted, '{}'::uuid[]) loop
    select * into t from public.tournaments where id = tid;

    select
      count(*) filter (
        where r.status in ('pending', 'payment_pending', 'approved', 'checked_in')
      ),
      count(*) filter (where r.status = 'waitlisted')
    into consumed, waiting
    from public.registrations r
    where r.form_id = f.id
      and r.tournament_id = tid;

    if f.capacity is null or consumed < f.capacity then
      child_status := 'pending';
    elsif f.waitlist_enabled then
      child_status := 'waitlisted';
      waitlisted_count := waitlisted_count + 1;
    else
      raise exception 'REGISTRATION_TOURNAMENT_FULL' using errcode = 'check_violation';
    end if;

    insert into public.registrations (
      organization_id, form_id, form_version, tournament_id, event_id,
      parent_registration_id, status, source, full_name, normalized_name,
      email, phone, dob, rating, federation, answers, public_token
    ) values (
      f.organization_id, f.id, f.version, tid, ev.id,
      parent.id, child_status, 'public', parent.full_name, parent.normalized_name,
      parent.email, parent.phone, parent.dob, parent.rating, parent.federation,
      _answers, public.generate_public_token()
    )
    returning * into child;

    insert into public.registration_events (
      registration_id, organization_id, event_type, from_status, to_status, payload
    ) values (
      child.id, f.organization_id, 'submitted', null, child_status,
      jsonb_build_object(
        'source', 'public',
        'scope', 'event_entry',
        'form_version', f.version,
        'parent_registration_id', parent.id
      )
    );

    entries := entries || jsonb_build_object(
      'tournament_id', tid,
      'name', t.name,
      'slug', t.slug,
      'registration_id', child.id,
      'public_token', child.public_token,
      'status', child.status,
      'reference', upper(substr(child.public_token, 1, 8)),
      'waitlist_position',
        case when child.status = 'waitlisted' then waiting + 1 else null end
    );
  end loop;

  if array_length(wanted, 1) is not null and waitlisted_count = array_length(wanted, 1) then
    update public.registrations set status = 'waitlisted', updated_at = now()
    where id = parent.id
    returning * into parent;
  end if;

  if _duplicate_report is not null
     and jsonb_typeof(_duplicate_report) = 'object'
     and coalesce(jsonb_array_length(_duplicate_report -> 'matches'), 0) > 0 then
    insert into public.registration_events (
      registration_id, organization_id, event_type, from_status, to_status, payload
    ) values (
      parent.id, f.organization_id, 'duplicate_detected',
      parent.status, parent.status, _duplicate_report
    );
  end if;

  return jsonb_build_object(
    'registration_id', parent.id,
    'public_token', parent.public_token,
    'status', parent.status,
    'sequence', parent.sequence,
    'reference', upper(substr(parent.public_token, 1, 8)),
    'confirmation_message', f.confirmation_message,
    'entries', entries
  );
end;
$$;

revoke all on function public.public_submit_event_registration(
  text, uuid[], jsonb, text, text, text, text, date, int, text, jsonb
) from public;
grant execute on function public.public_submit_event_registration(
  text, uuid[], jsonb, text, text, text, text, date, int, text, jsonb
) to anon, authenticated, service_role;

-- Down: re-apply 20260828000000 and 20260865000000.

