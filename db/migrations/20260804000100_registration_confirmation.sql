-- Migration: 0030 - registration confirmation (Phase 4 / ADR-0031)
-- Purpose: the orchestration layer. Additive only.
--
-- Phase 4 introduces NO new state. No new table, no new column, no enum
-- change. It composes what the owning modules already expose:
--
--   registration owns  registration status, capacity, numbering, enrolment
--   payment owns       payment status (a fact about money)
--   confirmation       reads both, and asks the registration machine to act
--
-- What this adds:
--   * registration_confirmation_number(sequence) — mirrors
--     formatRegistrationNumber() in src/lib/registration/confirmation.ts
--   * organizer_confirm_registration(registration_id, note) — the explicit
--     organizer action. Verifies the payment fact, generates the registration
--     number, then delegates to registration_apply_approval, which is still the
--     only code that creates the player and the tournament_players row.
--   * public_registration_status(token) — a non-PII registrant-facing
--     projection of registration + payment + confirmation state.
--
-- organizer_decide_payment is NOT modified. Payment approval only makes a
-- registration ELIGIBLE for confirmation (ADR-0030 §4 stands).
--
-- Down:
--   drop function if exists public.public_registration_status(text);
--   drop function if exists public.organizer_confirm_registration(uuid, text);
--   drop function if exists public.registration_confirmation_number(bigint);

-- ---------------------------------------------------------------------------
-- 1. Registration number
-- ---------------------------------------------------------------------------
-- Derived from the immutable `sequence` the intake layer already assigns, so
-- it is unique per form, stable and race-free without a counter. Generated at
-- confirmation time and only then; nothing backfills existing rows.

create or replace function public.registration_confirmation_number(_sequence bigint)
returns text
language sql
immutable
as $$
  select 'REG-' || lpad(_sequence::text, 6, '0');
$$;

-- ---------------------------------------------------------------------------
-- 2. The explicit organizer confirmation
-- ---------------------------------------------------------------------------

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

  -- Confirmation applies to the payment-gated path only. Manual / auto forms
  -- keep the Phase 2 approve action, untouched.
  if not has_payment and coalesce(frm.approval_mode, 'manual') <> 'on_payment' then
    raise exception 'CONFIRMATION_NOT_APPLICABLE' using errcode = 'check_violation';
  end if;

  -- Payment is read, never written. Approval of money is a precondition, not
  -- an outcome of this call.
  if not has_payment or pay.status <> 'approved' then
    raise exception 'CONFIRMATION_PAYMENT_NOT_VERIFIED' using errcode = 'check_violation';
  end if;

  -- Legality is the registration machine's decision, mirrored in SQL.
  if not public.registration_transition_allowed(r.status, 'approved') then
    raise exception 'REGISTRATION_TRANSITION_INVALID' using errcode = 'check_violation';
  end if;

  -- Numbering happens here: immediately before player creation and enrolment.
  number_assigned := coalesce(
    r.registration_number,
    public.registration_confirmation_number(r.sequence)
  );
  if r.registration_number is null then
    update public.registrations
       set registration_number = number_assigned
     where id = r.id;
  end if;

  -- Enrolment stays where it has always lived.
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
-- 3. Registrant-facing status projection
-- ---------------------------------------------------------------------------
-- Keyed by the registration's unguessable public_token, same pattern as
-- public_registration_view (ADR-0014). Returns NO PII: statuses, the reference
-- number and the tournament name only.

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
  tournament_name text;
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

  select t.name into tournament_name
  from public.tournaments t where t.id = r.tournament_id;

  return jsonb_build_object(
    'status', r.status,
    'approval_mode', coalesce(frm.approval_mode, 'manual'),
    'registration_number', r.registration_number,
    'tournament_name', tournament_name,
    'submitted_at', r.submitted_at,
    'payment', case when has_payment then jsonb_build_object(
      'status', pay.status,
      'has_proof', pay.screenshot_path is not null
    ) else null end
  );
end;
$$;

revoke all on function public.public_registration_status(text) from public;
grant execute on function public.public_registration_status(text) to anon, authenticated, service_role;
