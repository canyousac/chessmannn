-- Migration: tournament participation record for manually added players.
--
-- Problem: players added with "Add player" (or from a club / list / event sync)
-- only get a `tournament_players` row. Every tournament-scoped identifier and
-- the whole check-in system live on `public.registrations`:
--   * registration_number (<CODE>-<SEQ4>) is allocated per registration by
--     `registration_allocate_number` (20260829000000);
--   * attendance is `registration_checkins`, keyed 1:1 to a registration;
--   * QR passes resolve `registrations.public_token`.
-- So manual players had no number and could never be checked in.
--
-- Inspection result: there is no other suitable place. `tournament_players`
-- is the pairing engine's enrolment table and carries no number; `players` is
-- the shared organization identity and must not change. The registration row
-- is already the tournament participation boundary, and the enum value
-- `registration_source = 'organizer'` was reserved for exactly this case.
--
-- Design (additive):
--   1. `registrations.form_id` / `form_version` become nullable ONLY for
--      source = 'organizer' (check constraint). Form submissions are unchanged.
--   2. `tournament_participation_ensure(tournament_id, player_id)` creates an
--      approved organizer registration and allocates its number through the
--      existing allocator. Idempotent: a player that already has any live
--      registration for the tournament (form entry, earlier organizer row)
--      gets nothing new, so no duplicate IDs are ever issued.
--   3. A DEFERRED constraint trigger on `tournament_players` insert calls it at
--      commit time. Deferral matters: the approval path inserts the
--      tournament_players row before it links the registration, so at commit
--      the form registration is visible and no organizer row is created.
--   4. Unenrolling removes the organizer row (and its attendance); form
--      registrations are never touched.
--   5. If a form registration is later approved for a player who was added
--      manually first, the organizer row is retired and its attendance is
--      carried over to the form registration.
--   6. Backfill for every existing enrolment without a registration.
--
-- Untouched: form submissions, approval/confirmation, payments, capacity and
-- waitlist (all form-scoped: `r.form_id = f.id` never matches null), QR
-- parsing, check-in validation, numbering format, RLS policies.
--
-- Down:
--   drop trigger if exists trg_tournament_players_ensure_participation on public.tournament_players;
--   drop trigger if exists trg_tournament_players_remove_participation on public.tournament_players;
--   drop trigger if exists trg_registrations_retire_organizer_entry on public.registrations;
--   drop function if exists public.tournament_players_ensure_participation();
--   drop function if exists public.tournament_players_remove_participation();
--   drop function if exists public.registrations_retire_organizer_entry();
--   drop function if exists public.tournament_participation_ensure(uuid, uuid);
--   delete from public.registrations where source = 'organizer' and form_id is null;
--   alter table public.registrations drop constraint registrations_form_required;
--   alter table public.registrations alter column form_id set not null, alter column form_version set not null;

-- ---------------------------------------------------------------------------
-- 1. Organizer entries have no form
-- ---------------------------------------------------------------------------
alter table public.registrations alter column form_id drop not null;
alter table public.registrations alter column form_version drop not null;

alter table public.registrations drop constraint if exists registrations_form_required;
alter table public.registrations
  add constraint registrations_form_required
  check (
    (form_id is not null and form_version is not null)
    or (source = 'organizer' and tournament_id is not null)
  );

create index if not exists registrations_tournament_player_idx
  on public.registrations(tournament_id, player_id);

-- ---------------------------------------------------------------------------
-- 2. The single creation path
-- ---------------------------------------------------------------------------
create or replace function public.tournament_participation_ensure(
  _tournament_id uuid,
  _player_id uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  t public.tournaments%rowtype;
  p public.players%rowtype;
  tpid uuid;
  existing uuid;
  created uuid;
begin
  select * into t from public.tournaments where id = _tournament_id;
  if not found then
    return null;
  end if;

  -- Definer function: re-check the caller the same way RLS on registrations
  -- would. Service-role / migration contexts have no auth.uid() and pass.
  if auth.uid() is not null
     and not (public.is_org_member(t.organization_id, 'member')
              or public.has_role(auth.uid(), 'admin')) then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege';
  end if;

  select id into tpid from public.tournament_players
   where tournament_id = _tournament_id and player_id = _player_id;
  if tpid is null then
    return null; -- not enrolled (e.g. removed in the same transaction)
  end if;

  -- Any live registration already identifies this participant.
  select id into existing from public.registrations
   where tournament_id = _tournament_id
     and player_id = _player_id
     and deleted_at is null
   order by submitted_at asc
   limit 1;
  if existing is not null then
    perform public.registration_allocate_number(existing)
      where exists (
        select 1 from public.registrations
         where id = existing and registration_number is null
           and status in ('approved', 'checked_in')
      );
    return existing;
  end if;

  select * into p from public.players where id = _player_id;
  if not found then
    return null;
  end if;

  insert into public.registrations (
    organization_id, form_id, form_version, tournament_id, event_id,
    status, source, full_name, normalized_name, rating,
    player_id, tournament_player_id, reviewed_by, reviewed_at, public_token
  ) values (
    t.organization_id, null, null, t.id, null,
    'approved', 'organizer',
    left(p.name, 120),
    lower(trim(regexp_replace(p.name, '\s+', ' ', 'g'))),
    case when p.rating between 0 and 4000 then p.rating else null end,
    p.id, tpid, auth.uid(), now(),
    replace(gen_random_uuid()::text, '-', '')
  )
  returning id into created;

  perform public.registration_allocate_number(created);

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
  ) values (
    created, t.organization_id, 'added_by_organizer', null, 'approved', auth.uid(),
    jsonb_build_object('player_id', p.id, 'tournament_player_id', tpid)
  );

  return created;
end;
$$;

revoke all on function public.tournament_participation_ensure(uuid, uuid) from public;
grant execute on function public.tournament_participation_ensure(uuid, uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Every enrolment path, at commit time
-- ---------------------------------------------------------------------------
create or replace function public.tournament_players_ensure_participation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.tournament_participation_ensure(new.tournament_id, new.player_id);
  return null;
end;
$$;

drop trigger if exists trg_tournament_players_ensure_participation on public.tournament_players;
create constraint trigger trg_tournament_players_ensure_participation
  after insert on public.tournament_players
  deferrable initially deferred
  for each row execute function public.tournament_players_ensure_participation();

-- ---------------------------------------------------------------------------
-- 4. Unenrolling removes only the organizer entry
-- ---------------------------------------------------------------------------
create or replace function public.tournament_players_remove_participation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.registrations
   where source = 'organizer'
     and form_id is null
     and tournament_id = old.tournament_id
     and player_id = old.player_id;
  return old;
end;
$$;

drop trigger if exists trg_tournament_players_remove_participation on public.tournament_players;
create trigger trg_tournament_players_remove_participation
  after delete on public.tournament_players
  for each row execute function public.tournament_players_remove_participation();

-- ---------------------------------------------------------------------------
-- 5. A later form approval supersedes the organizer entry
-- ---------------------------------------------------------------------------
create or replace function public.registrations_retire_organizer_entry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_id uuid;
begin
  for old_id in
    select id from public.registrations
     where source = 'organizer' and form_id is null
       and tournament_id = new.tournament_id
       and player_id = new.player_id
       and id <> new.id
  loop
    update public.registration_checkins
       set registration_id = new.id
     where registration_id = old_id
       and not exists (select 1 from public.registration_checkins where registration_id = new.id);
    delete from public.registrations where id = old_id;
  end loop;
  return null;
end;
$$;

drop trigger if exists trg_registrations_retire_organizer_entry on public.registrations;
create trigger trg_registrations_retire_organizer_entry
  after update of status, player_id on public.registrations
  for each row
  when (
    new.source <> 'organizer'
    and new.tournament_id is not null
    and new.player_id is not null
    and new.status in ('approved', 'checked_in')
  )
  execute function public.registrations_retire_organizer_entry();

-- ---------------------------------------------------------------------------
-- 6. Backfill existing manual enrolments (one ID each, never a duplicate)
-- ---------------------------------------------------------------------------
do $$
declare
  tp_row record;
begin
  for tp_row in
    select tp_src.tournament_id, tp_src.player_id
      from public.tournament_players tp_src
     where not exists (
       select 1 from public.registrations r
        where r.tournament_id = tp_src.tournament_id
          and r.player_id = tp_src.player_id
          and r.deleted_at is null
     )
     order by tp_src.tournament_id, tp_src.seed nulls last, tp_src.created_at
  loop
    perform public.tournament_participation_ensure(
      tp_row.tournament_id,
      tp_row.player_id
    );
  end loop;
end;
$$;
