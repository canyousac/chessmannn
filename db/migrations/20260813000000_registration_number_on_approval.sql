-- Migration: issue the registration number on every approval path.
--
-- Regression (Phase 4 round 2, Issue 2): after approving an entry from the
-- registration inbox the registrant stayed without a registration number, and
-- the public status page kept rendering "Not issued yet".
--
-- Cause: `public.registration_confirmation_number(sequence)` was only called
-- from `organizer_confirm_registration` (the payment-gated path added in
-- 20260804000100). The Phase 2 approval path
-- (`organizer_review_registration` -> `registration_apply_approval`) and the
-- waitlist promotion path both set `status = 'approved'` without ever
-- assigning `registration_number`. Once approved, `organizer_confirm_registration`
-- can no longer run (approved -> approved is not a legal transition), so the
-- number could never be issued afterwards either.
--
-- Fix is additive and local to numbering: `registration_apply_approval` now
-- assigns the number when it is still null, using the same generator, inside
-- the same transaction and immediately before enrolment. Nothing else in the
-- function changes; `organizer_confirm_registration` keeps assigning the
-- number itself first, so its behaviour is unchanged (the coalesce below is a
-- no-op in that path). No workflow, state machine, payment or RLS change.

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

  -- Numbering: every approval issues one, exactly once.
  number_assigned := coalesce(
    r.registration_number,
    public.registration_confirmation_number(r.sequence)
  );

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

-- Backfill: entries approved before this migration have no number. Issue one
-- from the same generator so the inbox and the public status page agree.
update public.registrations
   set registration_number = public.registration_confirmation_number(sequence)
 where registration_number is null
   and status in ('approved', 'checked_in')
   and deleted_at is null;

-- Down:
-- (restore the 20260803000400 definition of registration_apply_approval)
