-- Migration: one canonical resolution for the public registration number.
--
-- Root cause of the REG-000xxx / OPE-0001 mismatch:
--   * public.registrations.registration_number is the authoritative public
--     number. Tournament-scoped rows carry <TOURNAMENT_CODE>-<SEQ4> (OPE-0001).
--   * An event-level registration is a parent row (tournament_id null) with
--     one child registration per selected tournament. Each child owns its own
--     tournament-scoped number.
--   * registration_allocate_number() still minted the legacy global
--     registration_confirmation_number(sequence) ('REG-' || lpad(seq, 6)) for
--     any row with tournament_id null, so an approved event parent received a
--     generic REG-000590 and was stored on the parent.
--   * organizer_confirm_registration() returned that value, so WhatsApp and
--     in-app notifications (which read the returned/context number) showed
--     REG-000590 while the tournament entry pass and entry status page showed
--     OPE-0001. public_registration_status() also returned the parent's REG
--     when opened with the parent token.
--
-- Fix (read-only resolution, no numbering format change, no data rewrite):
--   1. public.registration_canonical_number(registration_id) reads the number
--      already stored on the record: the tournament entry's own number for a
--      tournament-scoped row; the first numbered tournament entry for an
--      event-level parent; the parent's own stored number only when it has no
--      tournament entries (e.g. an event form with no tournament choice).
--      It never generates a number and never copies one between rows.
--   2. registration_allocate_number() no longer mints a generic REG- number
--      for an event parent that has tournament entries. It returns the entry's
--      stored canonical number without writing it to the parent (the unique
--      (organization_id, registration_number) index forbids duplicating it).
--   3. registration_apply_approval() and organizer_confirm_registration()
--      return the canonical number resolved after the entry-sync trigger has
--      approved/numbered the entries. Event-only registrations with no entries
--      keep the existing legacy behaviour byte-for-byte.
--   4. public_registration_status(), public_registration_notification_context()
--      and public_event_registration_status() expose the canonical number.
--
-- Untouched: any stored registration_number, internal UUIDs, public tokens /
-- QR payloads, payments, confirmation states, historical notification rows.
-- Existing event parents keep their stored value on the row; every consumer
-- now resolves OPE-0001 through the canonical function.
--
-- Down:
--   drop function if exists public.registration_canonical_number(uuid);
--   restore registration_allocate_number, registration_apply_approval,
--   organizer_confirm_registration from 20260829000000;
--   restore public_registration_status from 20260872000000;
--   restore public_registration_notification_context from 20260820000000;
--   restore public_event_registration_status from 20260836000000.

-- ---------------------------------------------------------------------------
-- 1. The single canonical read
-- ---------------------------------------------------------------------------
create or replace function public.registration_canonical_number(_registration_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    -- Tournament-scoped registration: its own stored number is canonical.
    case when own.tournament_id is not null then own.registration_number end,
    -- Event-level parent: the tournament entry owns the public number.
    (
      select c.registration_number
        from public.registrations c
       where c.parent_registration_id = own.id
         and c.deleted_at is null
         and c.registration_number is not null
       order by c.sequence asc
       limit 1
    ),
    -- No tournament entry (event form without a tournament choice): the
    -- parent's own stored number, never a freshly derived identifier.
    own.registration_number
  )
  from public.registrations own
  where own.id = _registration_id;
$$;

revoke all on function public.registration_canonical_number(uuid) from public;
grant execute on function public.registration_canonical_number(uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Allocator: never mint REG- for an event parent with tournament entries
-- ---------------------------------------------------------------------------
create or replace function public.registration_allocate_number(_registration_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  r public.registrations%rowtype;
  code text;
  seq int;
  assigned text;
begin
  select * into r from public.registrations where id = _registration_id for update;
  if not found then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if r.registration_number is not null then
    return r.registration_number;
  end if;

  -- Event-level registrations have no tournament of their own.
  if r.tournament_id is null then
    -- With tournament entries, the entry is the canonical source. Return its
    -- stored number without writing it onto the parent (the organization-wide
    -- unique index forbids two rows sharing one number).
    select c.registration_number into assigned
      from public.registrations c
     where c.parent_registration_id = r.id
       and c.deleted_at is null
       and c.registration_number is not null
     order by c.sequence asc
     limit 1;
    if assigned is not null then
      return assigned;
    end if;
    -- Entries exist but are not numbered yet (e.g. parent approval in flight,
    -- entries are approved by registrations_sync_event_entries). Leave the
    -- parent unnumbered instead of minting a generic REG- identifier.
    if exists (
      select 1 from public.registrations c
       where c.parent_registration_id = r.id
         and c.deleted_at is null
    ) then
      return null;
    end if;
    -- Event-only registration (form with no tournament choice): legacy form,
    -- unchanged.
    assigned := public.registration_confirmation_number(r.sequence);
    update public.registrations set registration_number = assigned where id = r.id;
    return assigned;
  end if;

  select registration_code into code from public.tournaments where id = r.tournament_id;
  if code is null then
    code := public.tournament_assign_registration_code(r.tournament_id);
  end if;

  -- Atomic allocation. next_seq is the value to hand out next; the statement
  -- row-locks the counter, so two concurrent approvals serialise here.
  insert into public.tournament_registration_counters as c (tournament_id, next_seq)
  values (r.tournament_id, 2)
  on conflict (tournament_id)
    do update set next_seq = c.next_seq + 1, updated_at = now()
  returning c.next_seq - 1 into seq;

  assigned := code || '-' || lpad(seq::text, 4, '0');

  update public.registrations
     set tournament_seq = seq,
         registration_number = assigned
   where id = r.id;

  return assigned;
end;
$$;

revoke all on function public.registration_allocate_number(uuid) from public;
grant execute on function public.registration_allocate_number(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Approval applies the canonical number, never a generic parent number
-- ---------------------------------------------------------------------------
create or replace function public.registration_apply_approval(
  _registration_id uuid,
  _reason text,
  _note text
)
returns void
language plpgsql
volatile
as $$
declare
  r public.registrations%rowtype;
  pid uuid;
  tpid uuid;
  number_assigned text;
begin
  select * into r from public.registrations where id = _registration_id for update;

  pid := public.registration_resolve_player(r.id);

  if r.tournament_id is not null then
    select id into tpid
    from public.tournament_players
    where tournament_id = r.tournament_id and player_id = pid;

    if tpid is null then
      insert into public.tournament_players (tournament_id, player_id)
      values (r.tournament_id, pid)
      returning id into tpid;
    end if;
  end if;

  -- Numbering: every tournament-scoped approval issues one, exactly once,
  -- from the database. An event parent with tournament entries gets no
  -- number of its own (the entries own theirs); an event-only registration
  -- with no entries keeps the legacy numbering.
  if r.tournament_id is not null
     or not exists (
       select 1 from public.registrations c
        where c.parent_registration_id = r.id
          and c.deleted_at is null
     ) then
    number_assigned := public.registration_allocate_number(r.id);
  else
    number_assigned := null;
  end if;

  update public.registrations
     set status = 'approved',
         registration_number = coalesce(number_assigned, registration_number),
         player_id = pid,
         tournament_player_id = tpid,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         review_note = coalesce(_note, review_note)
   where id = r.id;

  -- Child entries are approved (and numbered) by registrations_sync_event_entries
  -- during the update above; resolve the canonical number for the audit row.
  number_assigned := public.registration_canonical_number(r.id);

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
  ) values (
    r.id, r.organization_id,
    case when _reason = 'promote' then 'promoted' else 'approved' end,
    r.status, 'approved', auth.uid(),
    jsonb_strip_nulls(jsonb_build_object(
      'note', _note,
      'player_id', pid,
      'tournament_player_id', tpid,
      'registration_number', number_assigned
    ))
  );
end;
$$;

-- Confirmation path: returns the canonical public registration number.
create or replace function public.organizer_confirm_registration(
  _registration_id uuid,
  _note text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  r public.registrations%rowtype;
  frm public.registration_forms%rowtype;
  pay public.registration_payments%rowtype;
  has_payment boolean;
  number_assigned text;
begin
  select * into r from public.registrations where id = _registration_id for update;
  if not found or r.deleted_at is not null then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  select * into frm from public.registration_forms where id = r.form_id;

  select * into pay from public.registration_payments where registration_id = r.id;
  has_payment := found;

  if not has_payment and coalesce(frm.approval_mode, 'manual') <> 'on_payment' then
    raise exception 'CONFIRMATION_NOT_APPLICABLE' using errcode = 'check_violation';
  end if;

  if not has_payment or pay.status <> 'approved' then
    raise exception 'CONFIRMATION_PAYMENT_NOT_VERIFIED' using errcode = 'check_violation';
  end if;

  if not public.registration_transition_allowed(r.status, 'approved') then
    raise exception 'REGISTRATION_TRANSITION_INVALID' using errcode = 'check_violation';
  end if;

  perform public.registration_apply_approval(r.id, 'payment_captured', _note);

  -- Read the canonical number the registration record(s) now hold. For an
  -- event-level parent this is the entry's tournament-scoped number (OPE-0001).
  number_assigned := public.registration_canonical_number(r.id);

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
  ) values (
    r.id, r.organization_id, 'confirmed', r.status, 'approved', auth.uid(),
    jsonb_strip_nulls(jsonb_build_object(
      'note', _note,
      'registration_number', number_assigned,
      'payment_id', pay.id,
      'payment_status', pay.status
    ))
  );

  return jsonb_build_object(
    'registration_id', r.id,
    'from_status', r.status,
    'to_status', 'approved',
    'registration_number', number_assigned
  );
end;
$$;

revoke all on function public.organizer_confirm_registration(uuid, text) from public;
grant execute on function public.organizer_confirm_registration(uuid, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Public status: same canonical resolution for every status link
-- ---------------------------------------------------------------------------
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
  v_start_date date;
  v_end_date date;
  v_start_time text;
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

  -- Schedule: the section's own dates win, else the parent event's dates.
  v_start_date := coalesce(
    case when has_tournament then t.start_date end,
    case when has_event then e.start_date end
  );
  v_end_date := coalesce(
    case when has_tournament then t.end_date end,
    case when has_event then e.end_date end
  );
  v_start_time := coalesce(
    nullif(trim(coalesce(frm.registration_branding -> 'details' ->> 'start_time', '')), ''),
    case
      when has_event
        then nullif(trim(coalesce(e.registration_branding -> 'details' ->> 'start_time', '')), '')
    end
  );

  return jsonb_build_object(
    'status', r.status,
    'approval_mode', coalesce(frm.approval_mode, 'manual'),
    'registration_number', public.registration_canonical_number(r.id),
    'tournament_name', case when has_tournament then t.name else null end,
    'event_name', case when has_event then e.name else null end,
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
    'schedule', case when v_start_date is null then null else jsonb_build_object(
      'start_date', to_char(v_start_date, 'YYYY-MM-DD'),
      'end_date', case when v_end_date is null then null else to_char(v_end_date, 'YYYY-MM-DD') end,
      'start_time', v_start_time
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

-- ---------------------------------------------------------------------------
-- 5. Notification context: canonical number, never the parent's REG- fallback
-- ---------------------------------------------------------------------------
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
    'registration_number', public.registration_canonical_number(r.id),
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

-- ---------------------------------------------------------------------------
-- 6. Event-level status: expose the same canonical number for the parent
-- ---------------------------------------------------------------------------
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
    'registration_number', public.registration_canonical_number(p.id),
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

revoke all on function public.public_event_registration_status(text) from public;
grant execute on function public.public_event_registration_status(text)
  to anon, authenticated, service_role;

notify pgrst, 'reload schema';
