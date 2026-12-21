-- PROPOSED ONLY. Removes the history guard (revision 3) and restores the
-- registration review / soft-delete bodies from 20260803000400 verbatim.
-- No data is reshaped. It cannot recover records deleted at any time, and
-- entries withdrawn by registration exits while the guard was active stay
-- withdrawn (their history remains valid). No grants or RLS policies change.
begin;
drop trigger if exists trg_playoff_matches_lock_enrollments_upd on public.playoff_matches;
drop trigger if exists trg_playoff_matches_lock_enrollments_ins on public.playoff_matches;
drop trigger if exists trg_playoff_players_lock_enrollments_upd on public.playoff_players;
drop trigger if exists trg_playoff_players_lock_enrollments_ins on public.playoff_players;
drop trigger if exists trg_player_round_state_lock_enrollments_upd on public.player_round_state;
drop trigger if exists trg_player_round_state_lock_enrollments_ins on public.player_round_state;
drop trigger if exists trg_rounds_lock_bye_enrollment_upd on public.rounds;
drop trigger if exists trg_rounds_lock_bye_enrollment_ins on public.rounds;
drop trigger if exists trg_pairings_lock_enrollments_upd on public.pairings;
drop trigger if exists trg_pairings_lock_enrollments_ins on public.pairings;
drop trigger if exists trg_tournament_players_guard_identity_update on public.tournament_players;
drop trigger if exists trg_tournament_players_guard_history_delete on public.tournament_players;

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

drop function if exists public.release_tournament_enrollment(uuid);
drop function if exists public.tournament_player_withdrawal_round(uuid, uuid);
drop function if exists public.lock_tournament_history_enrollments();
drop function if exists public.guard_tournament_player_identity_update();
drop function if exists public.guard_tournament_player_history_delete();
drop function if exists public.tournament_player_has_history(uuid, uuid);
commit;
