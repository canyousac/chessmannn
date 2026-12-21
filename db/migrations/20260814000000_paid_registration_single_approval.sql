-- Migration: 0037 - paid registration single approval (Phase 4.2)
-- Purpose: workflow simplification only. No new state, no new table, no new
-- enum value, no new approval path.
--
-- Two additive changes:
--
--   1. Paid forms (`approval_mode = 'on_payment'`) enter the inbox already in
--      the reserved `payment_pending` status instead of flipping there only
--      once proof arrives. A BEFORE INSERT trigger does this, so
--      public_submit_registration is left untouched.
--
--   2. Approving a payment now performs the registration confirmation in the
--      same transaction, by calling the EXISTING
--      public.organizer_confirm_registration — which itself still delegates
--      numbering and enrolment to registration_apply_approval. No logic is
--      duplicated; the organizer simply no longer has to press a second
--      button. When the registration cannot legally move to `approved`
--      (already approved, rejected, withdrawn, ...) the payment decision
--      stands on its own exactly as before.
--
-- Down:
--   drop trigger if exists registrations_paid_status_default on public.registrations;
--   drop function if exists public.registrations_paid_status_default();
--   -- and restore organizer_decide_payment from 20260803001100.

-- ---------------------------------------------------------------------------
-- 1. Paid registrations start in `payment_pending`
-- ---------------------------------------------------------------------------

create or replace function public.registrations_paid_status_default()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  mode public.registration_approval_mode;
begin
  if new.status <> 'pending' then
    return new;
  end if;

  select approval_mode into mode
    from public.registration_forms
   where id = new.form_id;

  if mode = 'on_payment' then
    new.status := 'payment_pending';
  end if;

  return new;
end;
$$;

drop trigger if exists registrations_paid_status_default on public.registrations;
create trigger registrations_paid_status_default
  before insert on public.registrations
  for each row
  execute function public.registrations_paid_status_default();

-- ---------------------------------------------------------------------------
-- 2. Payment approval confirms the registration in the same transaction
-- ---------------------------------------------------------------------------

create or replace function public.organizer_decide_payment(
  _payment_id uuid,
  _decision text,
  _note text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  pay public.registration_payments;
  target public.payment_status;
  event_type text;
  reg public.registrations%rowtype;
  confirmation jsonb := null;
begin
  select * into pay from public.registration_payments where id = _payment_id for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  if _decision = 'approve' then
    target := 'approved';
    event_type := 'payment_approved';
  elsif _decision = 'reject' then
    target := 'rejected';
    event_type := 'payment_rejected';
  elsif _decision = 'request_reupload' then
    target := 'submitted';
    event_type := 'payment_reupload_requested';
  else
    raise exception 'PAYMENT_DECISION_INVALID';
  end if;

  -- Mirror of src/lib/payment/status.ts. Allowed transitions only.
  if not (
    (pay.status = 'pending_verification' and target in ('approved', 'rejected', 'submitted'))
    or (pay.status = 'submitted' and target = 'rejected')
    or (pay.status = 'rejected' and target = 'submitted')
  ) then
    raise exception 'PAYMENT_TRANSITION_INVALID';
  end if;

  if _decision <> 'approve' and coalesce(btrim(_note), '') = '' then
    raise exception 'PAYMENT_NOTE_REQUIRED';
  end if;

  update public.registration_payments
     set status = target,
         verified_by = auth.uid(),
         verified_at = now(),
         verification_note = _note,
         reupload_requested_at = case when _decision = 'request_reupload' then now()
                                      else reupload_requested_at end,
         screenshot_path = case when _decision = 'request_reupload' then null
                                else screenshot_path end,
         screenshot_uploaded_at = case when _decision = 'request_reupload' then null
                                       else screenshot_uploaded_at end,
         updated_at = now()
   where id = pay.id;

  insert into public.registration_payment_events
    (payment_id, registration_id, organization_id, event_type, from_status, to_status, actor_id, note)
  values
    (pay.id, pay.registration_id, pay.organization_id, event_type, pay.status, target, auth.uid(), _note);

  -- The decision is also visible on the registration timeline (Phase 2.5).
  insert into public.registration_events
    (registration_id, organization_id, event_type, actor_id, payload)
  values
    (pay.registration_id, pay.organization_id, event_type, auth.uid(),
     jsonb_build_object('from', pay.status, 'to', target, 'note', _note));

  -- Phase 4.2: a verified payment is the single organizer approval. The
  -- confirmation function owns numbering, enrolment and the timeline entry.
  if target = 'approved' then
    select * into reg from public.registrations where id = pay.registration_id;
    if found
       and reg.deleted_at is null
       and public.registration_transition_allowed(reg.status, 'approved')
    then
      confirmation := public.organizer_confirm_registration(reg.id, _note);
    end if;
  end if;

  return jsonb_build_object(
    'payment_id', pay.id,
    'from_status', pay.status,
    'to_status', target,
    'registration_id', pay.registration_id,
    'registration_status', case when confirmation is null then null else 'approved' end,
    'registration_number', confirmation -> 'registration_number'
  );
end;
$$;

revoke all on function public.organizer_decide_payment(uuid, text, text) from public;
grant execute on function public.organizer_decide_payment(uuid, text, text)
  to authenticated, service_role;
