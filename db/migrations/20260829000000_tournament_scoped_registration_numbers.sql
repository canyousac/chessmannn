-- Migration: tournament-scoped human-facing registration numbers.
--
-- Problem: `registration_number` was 'REG-' || lpad(sequence, 6) where
-- `sequence` is the global identity column on public.registrations. Numbers
-- therefore ran continuously across every tournament in an organization, so
-- nothing in the number said which tournament it belonged to and no
-- tournament started at 1.
--
-- Target: <TOURNAMENT_CODE>-<SEQ4>, e.g. U12-0001, U12-0002, U14-0001.
--
-- Design:
--   * tournaments.registration_code  — short, stable, unique per organization.
--     Derived once at creation, editable by the organizer only until the first
--     number is issued for that tournament, then locked by a trigger.
--   * registrations.tournament_seq   — the per-tournament ordinal.
--     unique (tournament_id, tournament_seq) is the hard guarantee.
--   * tournament_registration_counters — one row per tournament. Allocation is
--     a single atomic INSERT .. ON CONFLICT DO UPDATE .. RETURNING, which row
--     locks the counter, so concurrent approvals cannot collide. No MAX()+1.
--
-- Untouched: registrations.id (still the only identifier used by every
-- relationship), registrations.sequence (FIFO / waitlist position),
-- public_token and every public URL, answers/dynamic forms, payments,
-- check-in, QR tokens, notification event names, registration_events history.
--
-- Down: see the bottom of this file.

-- ---------------------------------------------------------------------------
-- 1. Tournament registration code
-- ---------------------------------------------------------------------------

alter table public.tournaments
  add column if not exists registration_code text;

alter table public.tournaments
  drop constraint if exists tournaments_registration_code_format;
alter table public.tournaments
  add constraint tournaments_registration_code_format
  check (registration_code is null or registration_code ~ '^[A-Z0-9]{2,10}$');

create unique index if not exists tournaments_org_registration_code_unique
  on public.tournaments(organization_id, registration_code)
  where registration_code is not null;

-- Deterministic derivation, mirrored exactly by deriveRegistrationCode()
-- in src/lib/registration/numbering.ts. Initials of the words plus any digits.
create or replace function public.tournament_derive_registration_code(_name text)
returns text
language plpgsql
immutable
as $$
declare
  tokens text[];
  tok text;
  letters text := '';
  digits text := '';
  compact text;
  code text;
begin
  tokens := regexp_split_to_array(upper(coalesce(_name, '')), '[^A-Z0-9]+');
  foreach tok in array coalesce(tokens, array[]::text[]) loop
    if tok = '' then
      continue;
    elsif tok ~ '^[0-9]+$' then
      digits := digits || tok;
    elsif length(letters) < 5 then
      letters := letters || substr(regexp_replace(tok, '[^A-Z]', '', 'g'), 1, 1);
    end if;
  end loop;

  digits := right(digits, 4);
  code := letters || digits;

  if length(code) < 2 then
    compact := regexp_replace(upper(coalesce(_name, '')), '[^A-Z0-9]', '', 'g');
    code := substr(compact, 1, 3);
  end if;

  code := substr(code, 1, 10);
  if length(code) < 2 then
    code := 'REG';
  end if;
  return code;
end;
$$;

-- Uniquifies the derived code inside the organization (CODE, CODE2, CODE3...).
create or replace function public.tournament_pick_registration_code(
  _organization_id uuid,
  _desired text
)
returns text
language plpgsql
volatile
as $$
declare
  stem text := substr(regexp_replace(upper(coalesce(_desired, '')), '[^A-Z0-9]', '', 'g'), 1, 10);
  candidate text;
  i int := 1;
begin
  if length(stem) < 2 then
    stem := 'REG';
  end if;
  loop
    candidate := case when i = 1 then stem else substr(stem, 1, 10 - length(i::text)) || i::text end;
    exit when not exists (
      select 1 from public.tournaments
      where organization_id = _organization_id and registration_code = candidate
    );
    i := i + 1;
    if i > 999 then
      candidate := substr(stem, 1, 4) || to_char(clock_timestamp(), 'SSMS');
      exit;
    end if;
  end loop;
  return candidate;
end;
$$;

-- Assigns a code to a tournament that has none yet (used by the allocator as a
-- safety net for rows created before this migration or by external inserts).
create or replace function public.tournament_assign_registration_code(_tournament_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  t public.tournaments%rowtype;
  code text;
begin
  select * into t from public.tournaments where id = _tournament_id for update;
  if not found then
    raise exception 'TOURNAMENT_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if t.registration_code is not null then
    return t.registration_code;
  end if;
  code := public.tournament_pick_registration_code(
    t.organization_id,
    public.tournament_derive_registration_code(coalesce(t.name, t.slug))
  );
  update public.tournaments set registration_code = code where id = t.id;
  return code;
end;
$$;

revoke all on function public.tournament_assign_registration_code(uuid) from public;
grant execute on function public.tournament_assign_registration_code(uuid)
  to authenticated, service_role;

-- Normalisation + lock. Existing registration numbers must never silently
-- change, so the code becomes immutable once the first number is issued.
create or replace function public.tournaments_registration_code_guard()
returns trigger
language plpgsql
as $$
begin
  if new.registration_code is not null then
    new.registration_code := upper(trim(new.registration_code));
  end if;

  if tg_op = 'UPDATE'
     and old.registration_code is not null
     and new.registration_code is distinct from old.registration_code
     and exists (
       select 1 from public.registrations
       where tournament_id = old.id and registration_number is not null
     ) then
    raise exception 'REGISTRATION_CODE_LOCKED' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tournaments_registration_code_guard on public.tournaments;
create trigger trg_tournaments_registration_code_guard
  before insert or update on public.tournaments
  for each row execute function public.tournaments_registration_code_guard();

-- ---------------------------------------------------------------------------
-- 2. Per-tournament ordinal + atomic counter
-- ---------------------------------------------------------------------------

alter table public.registrations
  add column if not exists tournament_seq int;

alter table public.registrations
  drop constraint if exists registrations_tournament_seq_positive;
alter table public.registrations
  add constraint registrations_tournament_seq_positive
  check (tournament_seq is null or tournament_seq > 0);

create unique index if not exists registrations_tournament_seq_unique
  on public.registrations(tournament_id, tournament_seq)
  where tournament_seq is not null;

-- Belt and braces: the rendered number is unique inside the organization too.
create unique index if not exists registrations_org_number_unique
  on public.registrations(organization_id, registration_number)
  where registration_number is not null;

create table if not exists public.tournament_registration_counters (
  tournament_id uuid primary key references public.tournaments(id) on delete cascade,
  next_seq int not null default 1 check (next_seq > 0),
  updated_at timestamptz not null default now()
);

grant select on public.tournament_registration_counters to authenticated;
grant all on public.tournament_registration_counters to service_role;
-- No anon grant, no client writes: allocation goes through the definer
-- function below and nothing else.

alter table public.tournament_registration_counters enable row level security;

drop policy if exists "tournament_registration_counters_select"
  on public.tournament_registration_counters;
create policy "tournament_registration_counters_select"
  on public.tournament_registration_counters for select to authenticated
  using (
    exists (
      select 1 from public.tournaments t
      where t.id = tournament_id
        and (public.is_org_member(t.organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
    )
  );

-- ---------------------------------------------------------------------------
-- 3. The single allocation path
-- ---------------------------------------------------------------------------
-- The database is the only authority. Callers never compute a number.
-- Idempotent: a registration that already has a number keeps it.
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

  -- Event-scoped registrations have no tournament to scope the number to;
  -- they keep the legacy global form so nothing regresses.
  if r.tournament_id is null then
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
-- 4. Use the allocator on every approval path
-- ---------------------------------------------------------------------------
-- Identical to 20260813000000 except that the number now comes from
-- registration_allocate_number instead of registration_confirmation_number.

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

  -- Numbering: every approval issues one, exactly once, from the database.
  number_assigned := public.registration_allocate_number(r.id);

  update public.registrations
     set status = 'approved',
         registration_number = number_assigned,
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
    jsonb_strip_nulls(jsonb_build_object(
      'note', _note,
      'player_id', pid,
      'tournament_player_id', tpid,
      'registration_number', number_assigned
    ))
  );
end;
$$;

-- Confirmation path: same change, everything else verbatim from 20260804000100.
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

  number_assigned := public.registration_allocate_number(r.id);

  perform public.registration_apply_approval(r.id, 'payment_captured', _note);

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
-- 5. Migration of existing data
-- ---------------------------------------------------------------------------
-- Codes first, then renumbering, then counter seeding. Only rows that already
-- carry a number are renumbered; unnumbered (pending / waitlisted) rows stay
-- unnumbered, exactly as before. Relative order per tournament is preserved by
-- ordering on the immutable `sequence`. Historical registration_events
-- payloads are deliberately NOT rewritten.

do $$
declare
  t record;
begin
  for t in
    select id, organization_id, name, slug
    from public.tournaments
    where registration_code is null
    order by created_at
  loop
    update public.tournaments
       set registration_code = public.tournament_pick_registration_code(
             t.organization_id,
             public.tournament_derive_registration_code(coalesce(t.name, t.slug))
           )
     where id = t.id;
  end loop;
end $$;

with ranked as (
  select
    r.id,
    r.tournament_id,
    row_number() over (partition by r.tournament_id order by r.sequence) as rn
  from public.registrations r
  where r.tournament_id is not null
    and r.registration_number is not null
)
update public.registrations r
   set tournament_seq = ranked.rn,
       registration_number = t.registration_code || '-' || lpad(ranked.rn::text, 4, '0')
  from ranked
  join public.tournaments t on t.id = ranked.tournament_id
 where r.id = ranked.id;

insert into public.tournament_registration_counters (tournament_id, next_seq)
select tournament_id, max(tournament_seq) + 1
  from public.registrations
 where tournament_seq is not null
 group by tournament_id
on conflict (tournament_id) do update
  set next_seq = greatest(excluded.next_seq, public.tournament_registration_counters.next_seq),
      updated_at = now();

-- Down:
-- drop function if exists public.registration_allocate_number(uuid);
-- drop trigger if exists trg_tournaments_registration_code_guard on public.tournaments;
-- drop function if exists public.tournaments_registration_code_guard();
-- drop function if exists public.tournament_assign_registration_code(uuid);
-- drop function if exists public.tournament_pick_registration_code(uuid, text);
-- drop function if exists public.tournament_derive_registration_code(text);
-- drop table if exists public.tournament_registration_counters;
-- drop index if exists public.registrations_org_number_unique;
-- drop index if exists public.registrations_tournament_seq_unique;
-- alter table public.registrations drop column if exists tournament_seq;
-- drop index if exists public.tournaments_org_registration_code_unique;
-- alter table public.tournaments drop column if exists registration_code;
-- (restore the 20260813000000 registration_apply_approval and the
--  20260804000100 organizer_confirm_registration definitions)
