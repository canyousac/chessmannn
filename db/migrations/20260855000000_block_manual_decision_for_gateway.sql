-- Migration: 0077 - Phase 7.2 organizer decision isolation for gateway payments.
--
-- `public.organizer_decide_payment` is the single organizer write path for
-- payment decisions. Until now it accepted any payment row, so an organizer
-- could reject a live Cashfree intent (`method = 'gateway'`, status
-- `submitted`) or push a failed gateway payment back to `submitted`, dragging
-- an automatically verified payment into the manual verification queue.
--
-- This migration re-creates the function with ONE added guard, placed right
-- after the row is loaded and BEFORE any mutation: a gateway payment raises
-- PAYMENT_GATEWAY_NOT_MANUAL. Nothing is updated, no registration is
-- confirmed and no audit event is written.
--
-- Manual (`upi_qr` / `bank_transfer` / `upi_intent`) behaviour is byte-for-byte
-- the body that shipped in 20260814000000_paid_registration_single_approval.sql:
-- same decisions, same transition mirror, same note requirement, same audit
-- rows, same registration confirmation. Historical rows are untouched.
--
-- Rollback:
--   restore organizer_decide_payment from 20260814000000.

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

  -- Phase 7.2: gateway payments are verified by the provider. No manual
  -- approve / reject / request_reupload, and no path back into manual
  -- verification. Raised before any mutation.
  if pay.method = 'gateway' then
    raise exception 'PAYMENT_GATEWAY_NOT_MANUAL';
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
