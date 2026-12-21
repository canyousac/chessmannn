-- PROPOSED ONLY: do not apply without approval and hosted-schema verification.
--
-- Tournament enrollment history guard (revision 3).
--   1. BEFORE DELETE on tournament_players refuses removing an entry whose
--      (tournament, player) has history: pairing either colour, round bye,
--      player-round state as player or opponent, playoff seed, playoff match as
--      white/black/winner. Genuine parent tournament cascades still work.
--   2. BEFORE UPDATE OF player_id, tournament_id refuses re-pointing an entry
--      with history. Withdrawal/reinstatement fields are not affected.
--   3. History writers (pairings, rounds.bye_player_id, player_round_state,
--      playoff_players, playoff_matches) lock every referenced enrollment
--      FOR SHARE and only then validate it:
--        - every referenced player must still be enrolled, otherwise 23503;
--        - pairings/byes additionally require the player to be eligible for
--          that round (active, or withdrawn from a later round).
--      Lock ordering, both directions:
--        writer first  -> DELETE / identity UPDATE / withdrawal wait, then the
--                         guard sees the committed history and refuses;
--        removal first -> the writer waits, re-reads under READ COMMITTED,
--                         finds no enrollment and refuses with 23503.
--   4. Registration review exits and soft delete withdraw an entry with history
--      instead of deleting it (release_tournament_enrollment), with an audit event.
-- No RLS policy, grant, result, pairing algorithm, standings or tie-break changes.
-- Triggers run for service_role too (BYPASSRLS skips policies, not triggers).
begin;

create function public.tournament_player_has_history(_tournament_id uuid, _player_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1 from public.rounds r
    where r.tournament_id = _tournament_id and r.bye_player_id = _player_id
  ) or exists (
    select 1 from public.rounds r
    join public.pairings p on p.round_id = r.id
    where r.tournament_id = _tournament_id
      and (p.white_player_id = _player_id or p.black_player_id = _player_id)
  ) or exists (
    select 1 from public.player_round_state s
    where s.tournament_id = _tournament_id
      and (s.player_id = _player_id or s.opponent_id = _player_id)
  ) or exists (
    select 1 from public.playoffs f
    join public.playoff_players pp on pp.playoff_id = f.id
    where f.tournament_id = _tournament_id and pp.player_id = _player_id
  ) or exists (
    select 1 from public.playoffs f
    join public.playoff_rounds pr on pr.playoff_id = f.id
    join public.playoff_matches m on m.playoff_round_id = pr.id
    where f.tournament_id = _tournament_id
      and (m.white_player_id = _player_id or m.black_player_id = _player_id
        or m.winner_player_id = _player_id)
  );
$$;

create function public.guard_tournament_player_history_delete()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  -- Genuine parent cascade. SECURITY DEFINER (table owner) reads past RLS, so
  -- an RLS-hidden parent is never mistaken for a cascade.
  if not exists (select 1 from public.tournaments t where t.id = old.tournament_id) then
    return old;
  end if;
  if public.tournament_player_has_history(old.tournament_id, old.player_id) then
    raise exception using
      errcode = '23503',
      constraint = 'tournament_player_history',
      message = 'Cannot remove a player with tournament history; use Withdraw player instead.';
  end if;
  return old;
end;
$$;

create function public.guard_tournament_player_identity_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if public.tournament_player_has_history(old.tournament_id, old.player_id) then
    raise exception using
      errcode = '23503',
      constraint = 'tournament_player_history',
      message = 'Cannot change the player or tournament of an entry with tournament history.';
  end if;
  return new;
end;
$$;

create function public.lock_tournament_history_enrollments()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  _tournament_id uuid;
  _round_number int;          -- set only where round eligibility applies
  _players uuid[];
  _player uuid;
  _active boolean;
  _withdrawn_round int;
begin
  if tg_table_name = 'pairings' then
    select r.tournament_id, r.round_number into _tournament_id, _round_number
    from public.rounds r where r.id = new.round_id;
    _players := array[new.white_player_id, new.black_player_id];
  elsif tg_table_name = 'rounds' then
    _tournament_id := new.tournament_id;
    _round_number := new.round_number;
    _players := array[new.bye_player_id];
  elsif tg_table_name = 'player_round_state' then
    _tournament_id := new.tournament_id;
    _players := array[new.player_id, new.opponent_id];
  elsif tg_table_name = 'playoff_players' then
    select f.tournament_id into _tournament_id from public.playoffs f where f.id = new.playoff_id;
    _players := array[new.player_id];
  elsif tg_table_name = 'playoff_matches' then
    select f.tournament_id into _tournament_id
    from public.playoff_rounds pr join public.playoffs f on f.id = pr.playoff_id
    where pr.id = new.playoff_round_id;
    _players := array[new.white_player_id, new.black_player_id, new.winner_player_id];
  end if;

  if _tournament_id is null then
    return new;  -- the row's own FK/NOT NULL checks report a missing parent
  end if;

  -- Lock in a stable order (fewer deadlocks; PostgreSQL aborts one side of any
  -- deadlock, so no inconsistent state can commit), then validate the locked,
  -- latest committed enrollment.
  for _player in
    select distinct u from unnest(_players) as u where u is not null order by u
  loop
    select tp.is_active, tp.withdrawn_round into _active, _withdrawn_round
    from public.tournament_players tp
    where tp.tournament_id = _tournament_id and tp.player_id = _player
    for share;

    if not found then
      raise exception using
        errcode = '23503',
        constraint = 'tournament_player_enrollment',
        message = 'A player in this ' || replace(tg_table_name, '_', ' ')
          || ' is no longer entered in the tournament. Refresh the player list and pair again.',
        detail = 'player_id=' || _player::text;
    end if;

    if _round_number is not null and not _active
       and (_withdrawn_round is null or _round_number >= _withdrawn_round) then
      raise exception using
        errcode = '23503',
        constraint = 'tournament_player_eligibility',
        message = 'A player in round ' || _round_number
          || ' has withdrawn from the tournament. Refresh the player list and pair again.',
        detail = 'player_id=' || _player::text;
    end if;
  end loop;
  return new;
end;
$$;

-- Round from which a player who leaves now no longer plays; mirrors
-- planWithdrawal (src/lib/tournaments/withdrawal.ts) in its acknowledged form.
create function public.tournament_player_withdrawal_round(_tournament_id uuid, _player_id uuid)
returns int
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  open_round record;
  last_completed int;
  board record;
begin
  select coalesce(max(r.round_number), 0) into last_completed
  from public.rounds r where r.tournament_id = _tournament_id and r.status = 'completed';

  select r.id, r.round_number into open_round
  from public.rounds r
  where r.tournament_id = _tournament_id and r.status <> 'completed'
  order by r.round_number limit 1;

  if not found then
    return last_completed + 1;
  end if;

  select p.is_bye, exists (select 1 from public.results x where x.pairing_id = p.id) as decided
    into board
  from public.pairings p
  where p.round_id = open_round.id
    and (p.white_player_id = _player_id or p.black_player_id = _player_id)
  limit 1;

  if not found then
    if exists (select 1 from public.rounds r where r.id = open_round.id and r.bye_player_id = _player_id) then
      return open_round.round_number + 1;
    end if;
    return open_round.round_number;
  end if;
  if board.is_bye or board.decided then
    return open_round.round_number + 1;
  end if;
  return open_round.round_number;
end;
$$;

-- Releases an enrollment for a registration exit. Runs as the caller, so the
-- existing RLS decides who may delete/update. Returns 'deleted', 'withdrawn',
-- 'already_withdrawn' or 'absent' (no visible row; matches the old no-op).
create function public.release_tournament_enrollment(_tournament_player_id uuid)
returns text
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  tp record;
  refused_by text;
begin
  begin
    delete from public.tournament_players where id = _tournament_player_id;
    if found then
      return 'deleted';
    end if;
    return 'absent';
  exception when foreign_key_violation then
    get stacked diagnostics refused_by = constraint_name;
    if refused_by is distinct from 'tournament_player_history' then
      raise;
    end if;
  end;

  select * into tp from public.tournament_players where id = _tournament_player_id for update;
  if not found then
    return 'absent';
  end if;
  if not tp.is_active then
    return 'already_withdrawn';
  end if;
  update public.tournament_players
     set is_active = false,
         withdrawn_round = public.tournament_player_withdrawal_round(tp.tournament_id, tp.player_id)
   where id = _tournament_player_id;
  return 'withdrawn';
end;
$$;

revoke all on function public.tournament_player_has_history(uuid, uuid) from public, anon, authenticated;
revoke all on function public.guard_tournament_player_history_delete() from public, anon, authenticated;
revoke all on function public.guard_tournament_player_identity_update() from public, anon, authenticated;
revoke all on function public.lock_tournament_history_enrollments() from public, anon, authenticated;
revoke all on function public.tournament_player_withdrawal_round(uuid, uuid) from public, anon;
revoke all on function public.release_tournament_enrollment(uuid) from public, anon;
grant execute on function public.tournament_player_withdrawal_round(uuid, uuid) to authenticated, service_role;
grant execute on function public.release_tournament_enrollment(uuid) to authenticated, service_role;

create trigger trg_tournament_players_guard_history_delete
before delete on public.tournament_players
for each row execute function public.guard_tournament_player_history_delete();

create trigger trg_tournament_players_guard_identity_update
before update of player_id, tournament_id on public.tournament_players
for each row
when (old.player_id is distinct from new.player_id
   or old.tournament_id is distinct from new.tournament_id)
execute function public.guard_tournament_player_identity_update();

create trigger trg_pairings_lock_enrollments_ins
before insert on public.pairings
for each row execute function public.lock_tournament_history_enrollments();
create trigger trg_pairings_lock_enrollments_upd
before update of round_id, white_player_id, black_player_id on public.pairings
for each row
when (old.round_id is distinct from new.round_id
   or old.white_player_id is distinct from new.white_player_id
   or old.black_player_id is distinct from new.black_player_id)
execute function public.lock_tournament_history_enrollments();

create trigger trg_rounds_lock_bye_enrollment_ins
before insert on public.rounds
for each row when (new.bye_player_id is not null)
execute function public.lock_tournament_history_enrollments();
create trigger trg_rounds_lock_bye_enrollment_upd
before update of tournament_id, round_number, bye_player_id on public.rounds
for each row
when (new.bye_player_id is not null
  and (old.bye_player_id is distinct from new.bye_player_id
    or old.tournament_id is distinct from new.tournament_id
    or old.round_number is distinct from new.round_number))
execute function public.lock_tournament_history_enrollments();

create trigger trg_player_round_state_lock_enrollments_ins
before insert on public.player_round_state
for each row execute function public.lock_tournament_history_enrollments();
create trigger trg_player_round_state_lock_enrollments_upd
before update of tournament_id, player_id, opponent_id on public.player_round_state
for each row
when (old.tournament_id is distinct from new.tournament_id
   or old.player_id is distinct from new.player_id
   or old.opponent_id is distinct from new.opponent_id)
execute function public.lock_tournament_history_enrollments();

create trigger trg_playoff_players_lock_enrollments_ins
before insert on public.playoff_players
for each row execute function public.lock_tournament_history_enrollments();
create trigger trg_playoff_players_lock_enrollments_upd
before update of playoff_id, player_id on public.playoff_players
for each row
when (old.playoff_id is distinct from new.playoff_id or old.player_id is distinct from new.player_id)
execute function public.lock_tournament_history_enrollments();

create trigger trg_playoff_matches_lock_enrollments_ins
before insert on public.playoff_matches
for each row execute function public.lock_tournament_history_enrollments();
create trigger trg_playoff_matches_lock_enrollments_upd
before update of playoff_round_id, white_player_id, black_player_id, winner_player_id
on public.playoff_matches
for each row
when (old.playoff_round_id is distinct from new.playoff_round_id
   or old.white_player_id is distinct from new.white_player_id
   or old.black_player_id is distinct from new.black_player_id
   or old.winner_player_id is distinct from new.winner_player_id)
execute function public.lock_tournament_history_enrollments();

-- Registration exits: same bodies as 20260803000400 except enrollment release.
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
  enrollment_outcome text;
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
      -- Revision 2: an entry with game history is withdrawn (kept for standings
      -- and opponents' results) instead of deleted; a clean entry is still removed.
      enrollment_outcome := public.release_tournament_enrollment(r.tournament_player_id);
      if enrollment_outcome <> 'withdrawn' then
        update public.registrations set tournament_player_id = null where id = r.id;
      end if;
      insert into public.registration_events (
        registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
      ) values (
        r.id, r.organization_id, 'enrollment_released', _to_status, _to_status, auth.uid(),
        jsonb_build_object('outcome', enrollment_outcome)
      );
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
  enrollment_outcome text;
begin
  select * into r from public.registrations where id = _registration_id for update;
  if not found then
    raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if r.deleted_at is not null then
    return jsonb_build_object('registration_id', r.id, 'already_deleted', true);
  end if;

  if r.tournament_player_id is not null then
    -- Revision 2: withdraw (not delete) an entry with game history.
    enrollment_outcome := public.release_tournament_enrollment(r.tournament_player_id);
  end if;

  update public.registrations
     set deleted_at = now(), deleted_by = auth.uid(),
         tournament_player_id = case when enrollment_outcome = 'withdrawn'
                                     then r.tournament_player_id end
   where id = r.id;

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, actor_id, payload
  ) values (r.id, r.organization_id, 'deleted', r.status, r.status, auth.uid(),
          jsonb_strip_nulls(jsonb_build_object('enrollment', enrollment_outcome)));

  if r.status in ('pending', 'payment_pending', 'approved', 'checked_in') then
    promoted := public.registration_promote_waitlist(r.form_id);
  end if;

  return jsonb_build_object('registration_id', r.id, 'promoted', promoted);
end;
$$;

commit;
