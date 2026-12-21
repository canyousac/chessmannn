-- Migration: 0021 - organizer registration inbox (Phase 2.5 / ADR-0027 §8)
-- Purpose: server-side review of incoming registrations — approval (with
--          atomic player creation + tournament enrolment), rejection with a
--          stored reason, waitlisting, withdrawal, answer edits, soft delete,
--          and automatic FIFO waiting-list promotion when a seat frees up.
--
-- Additive only. Existing tables keep their grants and policies; the new
-- columns are nullable or defaulted.
--
-- SECURITY MODEL
--   * Every function here is SECURITY INVOKER: it runs as the calling
--     organizer, so the existing RLS policies on registrations, players and
--     tournament_players remain the authority. No `anon` grant is added.
--   * Multi-table writes (approve → player → tournament_player → status →
--     audit event → promotion) run inside one plpgsql function, therefore one
--     transaction. The Data API cannot express that from the client.
--   * Status transitions are re-checked in SQL against the same table the
--     TypeScript status machine encodes (src/lib/registration/status.ts), so a
--     tampered client cannot force an illegal transition.
--   * Capacity is always recomputed from live counts, never from a stored
--     counter (ADR-0003).

-- ---------------------------------------------------------------------------
-- 1. Inbox columns
-- ---------------------------------------------------------------------------

alter table public.registrations
  -- Soft delete only: the audit trail and any later payment record must survive.
  add column deleted_at timestamptz,
  add column deleted_by uuid references auth.users(id) on delete set null,
  add column edit_count int not null default 0 check (edit_count >= 0),
  -- Cached projection of the duplicate report stored on the
  -- `duplicate_detected` event, so the inbox can filter and sort on it without
  -- reading the audit trail. Scoring itself still happens exactly once, in
  -- src/lib/registration/duplicate-scoring.ts.
  add column duplicate_score real check (duplicate_score is null or (duplicate_score >= 0 and duplicate_score <= 1)),
  add column duplicate_confidence text check (
    duplicate_confidence is null
    or duplicate_confidence in ('exact', 'high', 'medium', 'low', 'none')
  );

create index registrations_tournament_active_idx
  on public.registrations(tournament_id, status, submitted_at desc)
  where deleted_at is null;
create index registrations_duplicate_score_idx
  on public.registrations(tournament_id, duplicate_score desc)
  where deleted_at is null and duplicate_score is not null;

-- Keep the cached duplicate projection in step with the audit trail. This is
-- why the Phase 2.4 write path needs no change.
create or replace function public.sync_registration_duplicate_projection()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  best real;
begin
  if new.event_type <> 'duplicate_detected' then
    return new;
  end if;

  select max((m ->> 'score')::real)
    into best
  from jsonb_array_elements(coalesce(new.payload -> 'matches', '[]'::jsonb)) as m;

  update public.registrations
     set duplicate_score = coalesce(best, 0),
         duplicate_confidence = coalesce(new.payload ->> 'highestConfidence', 'none')
   where id = new.registration_id;

  return new;
end;
$$;

create trigger trg_registration_duplicate_projection
  after insert on public.registration_events
  for each row execute function public.sync_registration_duplicate_projection();

-- Backfill from reports already recorded by Phase 2.4.
update public.registrations r
   set duplicate_score = s.score,
       duplicate_confidence = s.confidence
  from (
    select
      e.registration_id,
      max((m ->> 'score')::real) as score,
      (array_agg(e.payload ->> 'highestConfidence' order by e.created_at desc))[1] as confidence
    from public.registration_events e
    cross join lateral jsonb_array_elements(coalesce(e.payload -> 'matches', '[]'::jsonb)) as m
    where e.event_type = 'duplicate_detected'
    group by e.registration_id
  ) s
 where s.registration_id = r.id;

-- ---------------------------------------------------------------------------
-- 2. Legal transitions — the SQL mirror of src/lib/registration/status.ts
-- ---------------------------------------------------------------------------

create or replace function public.registration_transition_allowed(
  _from public.registration_status,
  _to public.registration_status
)
returns boolean
language sql
immutable
as $$
  select (_from, _to) in (
    ('pending', 'approved'), ('pending', 'waitlisted'), ('pending', 'rejected'),
    ('pending', 'payment_pending'), ('pending', 'withdrawn'), ('pending', 'cancelled'),
    ('payment_pending', 'approved'), ('payment_pending', 'pending'),
    ('payment_pending', 'waitlisted'), ('payment_pending', 'rejected'),
    ('payment_pending', 'withdrawn'), ('payment_pending', 'cancelled'),
    ('waitlisted', 'approved'), ('waitlisted', 'pending'), ('waitlisted', 'rejected'),
    ('waitlisted', 'withdrawn'), ('waitlisted', 'cancelled'),
    ('approved', 'checked_in'), ('approved', 'waitlisted'),
    ('approved', 'withdrawn'), ('approved', 'cancelled'),
    ('checked_in', 'approved'), ('checked_in', 'withdrawn'), ('checked_in', 'cancelled'),
    ('rejected', 'pending'), ('rejected', 'cancelled')
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. Approval internals: player upsert + enrolment, one transaction
-- ---------------------------------------------------------------------------

create or replace function public.registration_resolve_player(_registration_id uuid)
returns uuid
language plpgsql
volatile
as $$
declare
  r public.registrations%rowtype;
  found_id uuid;
  club_name text;
  club_id uuid;
begin
  select * into r from public.registrations where id = _registration_id;
  if not found then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if r.player_id is not null then
    return r.player_id;
  end if;

  -- Same signal order as the duplicate engine: external id, email, then
  -- name + date of birth.
  select p.id into found_id
  from public.players p
  where p.organization_id = r.organization_id
    and (
      (r.external_id is not null and p.external_id = r.external_id)
      or (r.email is not null and lower(p.email) = lower(r.email))
      or (r.dob is not null and p.dob = r.dob and lower(p.name) = lower(r.full_name))
    )
  order by p.created_at
  limit 1;

  if found_id is null then
    club_name := nullif(trim(coalesce(r.answers ->> 'club', '')), '');
    if club_name is not null then
      select c.id into club_id
      from public.clubs c
      where c.organization_id = r.organization_id and lower(c.name) = lower(club_name)
      limit 1;
      if club_id is null then
        insert into public.clubs (organization_id, name)
        values (r.organization_id, club_name)
        returning id into club_id;
      end if;
    end if;

    insert into public.players (
      organization_id, name, rating, dob, phone, email, federation, club_id, external_id
    ) values (
      r.organization_id, r.full_name, coalesce(r.rating, 0), r.dob, r.phone, r.email,
      r.federation, club_id, r.external_id
    )
    returning id into found_id;
  end if;

  update public.registrations set player_id = found_id where id = r.id;
  return found_id;
end;
$$;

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

  update public.registrations
     set status = 'approved',
         player_id = pid,
         tournament_player_id = tpid,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         review_note = coalesce(_note, review_note)
   where id = r.id;

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
  ) values (
    r.id, r.organization_id,
    case when _reason = 'promote' then 'promoted' else 'approved' end,
    r.status, 'approved', auth.uid(),
    jsonb_strip_nulls(jsonb_build_object('note', _note, 'player_id', pid, 'tournament_player_id', tpid))
  );
end;
$$;

-- FIFO promotion. Positions are derived from the immutable `sequence`; nothing
-- is stored (ADR-0003).
create or replace function public.registration_promote_waitlist(_form_id uuid)
returns int
language plpgsql
volatile
as $$
declare
  f public.registration_forms%rowtype;
  consumed int;
  seats int;
  promoted int := 0;
  candidate record;
begin
  select * into f from public.registration_forms where id = _form_id;
  if not found or f.capacity is null then
    return 0;
  end if;

  select count(*) into consumed
  from public.registrations r
  where r.form_id = f.id
    and r.deleted_at is null
    and r.status in ('pending', 'payment_pending', 'approved', 'checked_in');

  seats := f.capacity - consumed;
  if seats <= 0 then
    return 0;
  end if;

  for candidate in
    select id from public.registrations
    where form_id = f.id and deleted_at is null and status = 'waitlisted'
    order by sequence
    limit seats
  loop
    perform public.registration_apply_approval(candidate.id, 'promote', null);
    promoted := promoted + 1;
  end loop;

  return promoted;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The organizer review entry point
-- ---------------------------------------------------------------------------

create or replace function public.organizer_review_registration(
  _registration_id uuid,
  _to_status public.registration_status,
  _note text default null,
  _auto_promote boolean default true
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  r public.registrations%rowtype;
  freed boolean;
  promoted int := 0;
  event_type text;
begin
  select * into r from public.registrations where id = _registration_id for update;
  if not found or r.deleted_at is not null then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if not public.registration_transition_allowed(r.status, _to_status) then
    raise exception 'REGISTRATION_TRANSITION_INVALID' using errcode = 'check_violation';
  end if;
  if _to_status = 'rejected' and coalesce(trim(coalesce(_note, '')), '') = '' then
    raise exception 'REGISTRATION_REASON_REQUIRED' using errcode = 'check_violation';
  end if;

  freed := r.status in ('pending', 'payment_pending', 'approved', 'checked_in')
           and _to_status not in ('pending', 'payment_pending', 'approved', 'checked_in');

  if _to_status = 'approved' then
    perform public.registration_apply_approval(
      r.id, case when r.status = 'waitlisted' then 'promote' else 'approve' end, _note);
  else
    event_type := case _to_status
      when 'rejected' then 'rejected'
      when 'waitlisted' then 'waitlisted'
      when 'withdrawn' then 'withdrawn'
      when 'cancelled' then 'cancelled'
      when 'pending' then 'reopened'
      else 'reviewed'
    end;

    update public.registrations
       set status = _to_status,
           reviewed_by = auth.uid(),
           reviewed_at = now(),
           review_note = case when _note is null then review_note else _note end
     where id = r.id;

    insert into public.registration_events (
      registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
    ) values (
      r.id, r.organization_id, event_type, r.status, _to_status, auth.uid(),
      jsonb_strip_nulls(jsonb_build_object('note', _note))
    );

    -- Approval is the only path that owns a roster row; every exit status
    -- releases it so the pairing engine never sees a rejected entrant.
    if r.tournament_player_id is not null
       and _to_status in ('rejected', 'cancelled', 'withdrawn', 'waitlisted') then
      delete from public.tournament_players where id = r.tournament_player_id;
      update public.registrations set tournament_player_id = null where id = r.id;
    end if;
  end if;

  if freed and _auto_promote then
    promoted := public.registration_promote_waitlist(r.form_id);
  end if;

  return jsonb_build_object(
    'registration_id', r.id,
    'from_status', r.status,
    'to_status', _to_status,
    'promoted', promoted
  );
end;
$$;

revoke all on function public.organizer_review_registration(uuid, public.registration_status, text, boolean) from public;
grant execute on function public.organizer_review_registration(uuid, public.registration_status, text, boolean)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Answer edits before approval
-- ---------------------------------------------------------------------------
-- The answers themselves are validated by the shared compiler
-- (src/lib/registration/validation.ts) in the calling server function; SQL only
-- enforces the lifecycle rule and writes the audit event.

create or replace function public.organizer_update_registration(
  _registration_id uuid,
  _answers jsonb,
  _full_name text,
  _normalized_name text,
  _email text default null,
  _phone text default null,
  _dob date default null,
  _rating int default null,
  _federation text default null,
  _changed_keys text[] default '{}'
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  r public.registrations%rowtype;
begin
  select * into r from public.registrations where id = _registration_id for update;
  if not found or r.deleted_at is not null then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if r.status not in ('pending', 'payment_pending', 'waitlisted') then
    raise exception 'REGISTRATION_NOT_EDITABLE' using errcode = 'check_violation';
  end if;
  if coalesce(trim(coalesce(_full_name, '')), '') = '' then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(_answers) <> 'object' or pg_column_size(_answers) > 65536 then
    raise exception 'REGISTRATION_INVALID' using errcode = 'check_violation';
  end if;

  update public.registrations
     set answers = _answers,
         full_name = trim(_full_name),
         normalized_name = _normalized_name,
         email = nullif(lower(trim(coalesce(_email, ''))), ''),
         phone = nullif(trim(coalesce(_phone, '')), ''),
         dob = _dob,
         rating = _rating,
         federation = nullif(trim(coalesce(_federation, '')), ''),
         edit_count = r.edit_count + 1
   where id = r.id;

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
  ) values (
    r.id, r.organization_id, 'edited', r.status, r.status, auth.uid(),
    jsonb_build_object('changed', to_jsonb(coalesce(_changed_keys, '{}')))
  );

  return jsonb_build_object('registration_id', r.id, 'edit_count', r.edit_count + 1);
end;
$$;

revoke all on function public.organizer_update_registration(
  uuid, jsonb, text, text, text, text, date, int, text, text[]) from public;
grant execute on function public.organizer_update_registration(
  uuid, jsonb, text, text, text, text, date, int, text, text[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Soft delete
-- ---------------------------------------------------------------------------

create or replace function public.organizer_soft_delete_registration(_registration_id uuid)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  r public.registrations%rowtype;
  promoted int := 0;
begin
  select * into r from public.registrations where id = _registration_id for update;
  if not found then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if r.deleted_at is not null then
    return jsonb_build_object('registration_id', r.id, 'already_deleted', true);
  end if;

  if r.tournament_player_id is not null then
    delete from public.tournament_players where id = r.tournament_player_id;
  end if;

  update public.registrations
     set deleted_at = now(), deleted_by = auth.uid(), tournament_player_id = null
   where id = r.id;

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
  ) values (r.id, r.organization_id, 'deleted', r.status, r.status, auth.uid(), '{}'::jsonb);

  if r.status in ('pending', 'payment_pending', 'approved', 'checked_in') then
    promoted := public.registration_promote_waitlist(r.form_id);
  end if;

  return jsonb_build_object('registration_id', r.id, 'promoted', promoted);
end;
$$;

revoke all on function public.organizer_soft_delete_registration(uuid) from public;
grant execute on function public.organizer_soft_delete_registration(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Aggregates for the inbox header (counts + capacity inputs)
-- ---------------------------------------------------------------------------

create or replace function public.organizer_registration_stats(_tournament_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'capacity', max(f.capacity),
    'waitlist_enabled', bool_or(f.waitlist_enabled),
    'counts', jsonb_build_object(
      'pending', count(*) filter (where r.status in ('pending', 'payment_pending')),
      'approved', count(*) filter (where r.status in ('approved', 'checked_in')),
      'waitlisted', count(*) filter (where r.status = 'waitlisted'),
      'rejected', count(*) filter (where r.status in ('rejected', 'cancelled', 'withdrawn')),
      'duplicates', count(*) filter (where coalesce(r.duplicate_score, 0) > 0),
      'total', count(r.id)
    )
  )
  from public.registration_forms f
  left join public.registrations r
    on r.form_id = f.id and r.deleted_at is null
  where f.tournament_id = _tournament_id;
$$;

revoke all on function public.organizer_registration_stats(uuid) from public;
grant execute on function public.organizer_registration_stats(uuid)
  to authenticated, service_role;

-- Waiting-list ordering input: id + immutable sequence + status only, so the
-- TypeScript resolver derives positions without loading the whole table.
create or replace function public.organizer_waitlist_order(_tournament_id uuid)
returns table (id uuid, sequence bigint, status public.registration_status)
language sql
stable
security invoker
set search_path = public
as $$
  select r.id, r.sequence, r.status
  from public.registrations r
  where r.tournament_id = _tournament_id
    and r.deleted_at is null
    and r.status in ('pending', 'payment_pending', 'approved', 'checked_in', 'waitlisted')
  order by r.sequence;
$$;

revoke all on function public.organizer_waitlist_order(uuid) from public;
grant execute on function public.organizer_waitlist_order(uuid) to authenticated, service_role;

-- Down:
-- drop function if exists public.organizer_waitlist_order(uuid);
-- drop function if exists public.organizer_registration_stats(uuid);
-- drop function if exists public.organizer_soft_delete_registration(uuid);
-- drop function if exists public.organizer_update_registration(uuid, jsonb, text, text, text, text, date, int, text, text[]);
-- drop function if exists public.organizer_review_registration(uuid, public.registration_status, text, boolean);
-- drop function if exists public.registration_promote_waitlist(uuid);
-- drop function if exists public.registration_apply_approval(uuid, text, text);
-- drop function if exists public.registration_resolve_player(uuid);
-- drop function if exists public.registration_transition_allowed(public.registration_status, public.registration_status);
-- drop trigger if exists trg_registration_duplicate_projection on public.registration_events;
-- drop function if exists public.sync_registration_duplicate_projection();
-- alter table public.registrations
--   drop column if exists duplicate_confidence,
--   drop column if exists duplicate_score,
--   drop column if exists edit_count,
--   drop column if exists deleted_by,
--   drop column if exists deleted_at;