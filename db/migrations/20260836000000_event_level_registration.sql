-- Migration: 0036 - event-level registration (Phase 3 / ADR-0027 §7)
-- Purpose: let a player register ONCE for an event and select one or more
--          eligible tournaments belonging to that event.
--
-- Additive only. No existing table, column, policy, grant or function body is
-- modified except:
--   * public.registrations gains one nullable column (parent_registration_id).
-- Every existing per-tournament surface keeps working untouched, because an
-- event submission FANS OUT into ordinary tournament-scoped registration rows.
--
-- DESIGN (deliberately NOT a parallel registration system):
--   parent row  -> public.registrations with event_id set, tournament_id null,
--                  form_id = the event-level registration_forms row.
--   child rows  -> one ordinary public.registrations row per selected
--                  tournament, with tournament_id + that tournament's own
--                  form_id/form_version, and parent_registration_id -> parent.
-- Consequences (all free, no new code paths):
--   * capacity / waitlist is decided per tournament from that tournament's own
--     form, by the same live-count rule as public_submit_registration;
--   * the organizer inbox, review, waitlist promotion, tournament-scoped
--     registration numbering (<CODE>-0001) and payment flow act on the child
--     rows exactly as they do for standalone submissions;
--   * registration_apply_approval keeps creating the tournament_players row,
--     so pairing/check-in/tournament pages recognise event entries with no
--     change whatsoever.
--
-- SECURITY: unchanged model. registrations keeps NO grant to anon; anonymous
-- callers reach exactly the three SECURITY DEFINER functions added here, each
-- keyed by an unguessable token (event slug is public by design, the returned
-- registration public_token is not).

-- ---------------------------------------------------------------------------
-- 1. Parent -> child linkage
-- ---------------------------------------------------------------------------

alter table public.registrations
  add column if not exists parent_registration_id uuid
    references public.registrations(id) on delete cascade;

comment on column public.registrations.parent_registration_id is
  'Set on tournament-scoped child rows created by public_submit_event_registration. '
  'Null for standalone submissions and for the event-level parent row itself.';

create index if not exists registrations_parent_idx
  on public.registrations(parent_registration_id)
  where parent_registration_id is not null;

-- A player cannot end up with two entries into the same tournament from one
-- event submission.
create unique index if not exists registrations_parent_tournament_unique
  on public.registrations(parent_registration_id, tournament_id)
  where parent_registration_id is not null;

-- A child row is always tournament-scoped; a parent is never its own child.
alter table public.registrations
  drop constraint if exists registrations_parent_is_tournament_scoped,
  drop constraint if exists registrations_parent_not_self;

alter table public.registrations
  add constraint registrations_parent_is_tournament_scoped
    check (parent_registration_id is null or tournament_id is not null),
  add constraint registrations_parent_not_self
    check (parent_registration_id is null or parent_registration_id <> id);

-- ---------------------------------------------------------------------------
-- 2. Read: the event-level registration form + selectable tournaments
-- ---------------------------------------------------------------------------
-- Returns `form: null` when the organizer has not published an event-level
-- form; the caller then falls back to the per-tournament chooser that already
-- exists (public_event_registration_index). Never returns PII.

create or replace function public.public_event_registration_form(_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with ev as (
    select * from public.events
    where slug = _slug and status <> 'draft'
  ),
  form as (
    select f.*
    from public.registration_forms f
    join ev on ev.id = f.event_id
    where f.tournament_id is null
      and f.status = 'published'
    order by f.created_at
    limit 1
  ),
  picks as (
    select
      t.id,
      t.name,
      t.slug,
      tf.public_token,
      tf.capacity,
      tf.waitlist_enabled,
      tf.opens_at,
      tf.closes_at,
      coalesce(ps.entry_fee, 0) as entry_fee,
      coalesce(ps.currency, 'INR') as currency,
      coalesce(c.consumed, 0) as consumed,
      coalesce(c.waiting, 0) as waiting
    from public.tournaments t
    join ev on ev.id = t.event_id
    join public.registration_forms tf
      on tf.tournament_id = t.id and tf.status = 'published'
    left join public.tournament_payment_settings ps on ps.tournament_id = t.id
    left join lateral (
      select
        count(*) filter (
          where r.status in ('pending', 'payment_pending', 'approved', 'checked_in')
        ) as consumed,
        count(*) filter (where r.status = 'waitlisted') as waiting
      from public.registrations r
      where r.form_id = tf.id
    ) c on true
    where t.status not in ('finished', 'archived')
  )
  select jsonb_build_object(
    'event', jsonb_build_object(
      'id', ev.id,
      'name', ev.name,
      'slug', ev.slug,
      'description', ev.description,
      'venue', ev.venue,
      'city', ev.city,
      'country', ev.country,
      'start_date', ev.start_date,
      'end_date', ev.end_date,
      'status', ev.status
    ),
    'form', (
      select jsonb_build_object(
        'id', form.id,
        'public_token', form.public_token,
        'name', form.name,
        'description', form.description,
        'status', form.status,
        'version', form.version,
        'opens_at', form.opens_at,
        'closes_at', form.closes_at,
        'capacity', form.capacity,
        'waitlist_enabled', form.waitlist_enabled,
        'confirmation_message', form.confirmation_message,
        'venue', form.venue,
        'entry_fee', form.entry_fee,
        'contact_name', form.contact_name,
        'contact_email', form.contact_email,
        'rules', form.rules
      ) from form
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
      join form on form.id = fld.form_id
    ), '[]'::jsonb),
    'tournaments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'tournament_id', p.id,
        'name', p.name,
        'slug', p.slug,
        'token', p.public_token,
        'capacity', p.capacity,
        'waitlist_enabled', p.waitlist_enabled,
        'opens_at', p.opens_at,
        'closes_at', p.closes_at,
        'entry_fee', p.entry_fee,
        'currency', p.currency,
        'consumed', p.consumed,
        'waiting', p.waiting,
        'full', p.capacity is not null and p.consumed >= p.capacity
      ) order by p.name)
      from picks p
    ), '[]'::jsonb)
  )
  from ev;
$$;

comment on function public.public_event_registration_form(text) is
  'Anonymous read of an event-level registration form plus the event tournaments a '
  'player may select. form is null when no event-level form is published.';

revoke all on function public.public_event_registration_form(text) from public;
grant execute on function public.public_event_registration_form(text)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Write: one submission, many tournament entries
-- ---------------------------------------------------------------------------
-- Atomic. Either the parent and every selected child row are written, or none
-- are. Per-tournament status (pending vs waitlisted) is resolved here from
-- live counts, exactly like public_submit_registration, so a tampered client
-- cannot claim a seat.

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
  tf public.registration_forms%rowtype;
  t public.tournaments%rowtype;
  parent public.registrations%rowtype;
  child public.registrations%rowtype;
  tid uuid;
  wanted uuid[];
  consumed int;
  waiting int;
  recent int;
  child_status public.registration_status;
  entries jsonb := '[]'::jsonb;
  waitlisted_count int := 0;
begin
  -- ---- event + event-level form -----------------------------------------
  select * into ev from public.events where slug = _slug;
  if not found or ev.status = 'draft' then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if ev.status = 'archived' then
    raise exception 'REGISTRATION_UNAVAILABLE' using errcode = 'check_violation';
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

  -- ---- payload ----------------------------------------------------------
  if coalesce(trim(_full_name), '') = '' then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(_answers) <> 'object' or pg_column_size(_answers) > 65536 then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;

  -- ---- tournament selection ---------------------------------------------
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into wanted
  from unnest(coalesce(_tournament_ids, '{}'::uuid[])) as x
  where x is not null;

  if array_length(wanted, 1) is null then
    raise exception 'REGISTRATION_NO_TOURNAMENT_SELECTED' using errcode = 'check_violation';
  end if;
  if array_length(wanted, 1) > 20 then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;

  -- Every selected tournament must belong to this event and be open.
  foreach tid in array wanted loop
    select * into t from public.tournaments where id = tid;
    if not found or t.event_id is distinct from ev.id then
      raise exception 'REGISTRATION_TOURNAMENT_INELIGIBLE' using errcode = 'check_violation';
    end if;
    if t.status in ('finished', 'archived') then
      raise exception 'REGISTRATION_TOURNAMENT_INELIGIBLE' using errcode = 'check_violation';
    end if;
  end loop;

  -- ---- abuse guard, once for the whole event submission ------------------
  select count(*) into recent
  from public.registrations r
  where r.event_id = ev.id
    and r.submitted_at > now() - interval '10 minutes'
    and (
      (_email is not null and lower(r.email) = lower(_email))
      or (_phone is not null and r.phone = _phone)
      or r.normalized_name = _normalized_name
    );
  if recent >= 6 then
    raise exception 'REGISTRATION_RATE_LIMITED' using errcode = 'too_many_connections';
  end if;

  -- ---- parent row: the single event-level registration -------------------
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
      'tournament_count', array_length(wanted, 1)
    )
  );

  -- ---- child rows: one ordinary tournament registration each -------------
  foreach tid in array wanted loop
    select * into t from public.tournaments where id = tid;

    select * into tf
    from public.registration_forms
    where tournament_id = tid and status = 'published'
    order by created_at
    limit 1;
    if not found then
      raise exception 'REGISTRATION_TOURNAMENT_INELIGIBLE' using errcode = 'check_violation';
    end if;
    if (tf.opens_at is not null and now() < tf.opens_at)
       or (tf.closes_at is not null and now() > tf.closes_at) then
      raise exception 'REGISTRATION_TOURNAMENT_CLOSED' using errcode = 'check_violation';
    end if;

    -- Same live-count capacity rule as public_submit_registration.
    select
      count(*) filter (
        where r.status in ('pending', 'payment_pending', 'approved', 'checked_in')
      ),
      count(*) filter (where r.status = 'waitlisted')
    into consumed, waiting
    from public.registrations r
    where r.form_id = tf.id;

    if tf.capacity is null or consumed < tf.capacity then
      child_status := 'pending';
    elsif tf.waitlist_enabled then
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
      tf.organization_id, tf.id, tf.version, tid, ev.id,
      parent.id, child_status, 'public', parent.full_name, parent.normalized_name,
      parent.email, parent.phone, parent.dob, parent.rating, parent.federation,
      _answers, public.generate_public_token()
    )
    returning * into child;

    insert into public.registration_events (
      registration_id, organization_id, event_type, from_status, to_status, payload
    ) values (
      child.id, tf.organization_id, 'submitted', null, child_status,
      jsonb_build_object(
        'source', 'public',
        'scope', 'event_entry',
        'form_version', tf.version,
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

  -- The parent mirrors the aggregate outcome so existing status vocabulary
  -- keeps its meaning: waitlisted only when nothing got a seat.
  if waitlisted_count = array_length(wanted, 1) then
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

comment on function public.public_submit_event_registration(
  text, uuid[], jsonb, text, text, text, text, date, int, text, jsonb
) is
  'Single anonymous event-level submission. Writes one event-scoped parent '
  'registration plus one ordinary tournament-scoped child registration per '
  'selected tournament, atomically.';

revoke all on function public.public_submit_event_registration(
  text, uuid[], jsonb, text, text, text, text, date, int, text, jsonb
) from public;
grant execute on function public.public_submit_event_registration(
  text, uuid[], jsonb, text, text, text, text, date, int, text, jsonb
) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Read: event-level registration status for the registrant
-- ---------------------------------------------------------------------------
-- Keyed by the parent registration's unguessable public_token. Returns only
-- the registrant's own data, so it echoes back nothing they did not submit.

create or replace function public.public_event_registration_status(_registration_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'registration_id', p.id,
    'status', p.status,
    'full_name', p.full_name,
    'reference', upper(substr(p.public_token, 1, 8)),
    'submitted_at', p.submitted_at,
    'event', jsonb_build_object(
      'name', e.name,
      'slug', e.slug,
      'venue', e.venue,
      'city', e.city,
      'start_date', e.start_date,
      'end_date', e.end_date
    ),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'registration_id', c.id,
        'tournament_id', c.tournament_id,
        'name', t.name,
        'slug', t.slug,
        'status', c.status,
        'registration_number', c.registration_number,
        'public_token', c.public_token,
        'reference', upper(substr(c.public_token, 1, 8))
      ) order by t.name)
      from public.registrations c
      join public.tournaments t on t.id = c.tournament_id
      where c.parent_registration_id = p.id
    ), '[]'::jsonb)
  )
  from public.registrations p
  join public.events e on e.id = p.event_id
  where p.public_token = _registration_token
    and p.tournament_id is null
    and p.deleted_at is null;
$$;

comment on function public.public_event_registration_status(text) is
  'Anonymous status lookup for an event-level registration, keyed by the parent '
  'registration public_token. Includes one row per tournament entry.';

revoke all on function public.public_event_registration_status(text) from public;
grant execute on function public.public_event_registration_status(text)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Down:
-- drop function if exists public.public_event_registration_status(text);
-- drop function if exists public.public_submit_event_registration(
--   text, uuid[], jsonb, text, text, text, text, date, int, text, jsonb);
-- drop function if exists public.public_event_registration_form(text);
-- alter table public.registrations
--   drop constraint if exists registrations_parent_not_self,
--   drop constraint if exists registrations_parent_is_tournament_scoped;
-- drop index if exists public.registrations_parent_tournament_unique;
-- drop index if exists public.registrations_parent_idx;
-- alter table public.registrations drop column if exists parent_registration_id;
