-- Migration: 0028 - organizer payment verification (Phase 3.5 / ADR-0028 §6)
-- Purpose: the organizer verification workspace. Additive only.
--
-- What this adds:
--   * audit + timeline table  public.registration_payment_events
--   * verification columns on public.registration_payments
--       ocr_report        — the immutable extraction report (Phase 3.3 model)
--       ocr_confidence    — 0..100, denormalised so the inbox can filter/sort
--       ocr_payment_app   — denormalised for the "Payment app" filter
--       ocr_corrections   — organizer-corrected values, kept SEPARATE from the
--                           original extraction so the report is never rewritten
--       internal_notes    — organizer-only notes
--       reupload_requested_at
--   * organizer_payment_inbox / organizer_payment_stats  (paginated reads)
--   * organizer_decide_payment  (the single decision write path)
--
-- The payment state machine is NOT duplicated. `organizer_decide_payment`
-- mirrors src/lib/payment/status.ts exactly:
--     approve          pending_verification -> approved
--     reject           pending_verification -> rejected
--                      submitted            -> rejected
--     request_reupload pending_verification -> submitted
--                      rejected             -> submitted
-- Anything else raises PAYMENT_TRANSITION_INVALID.
--
-- Registration status is untouched: payment is a fact about money, the
-- registration machine remains the authority on enrolment.

-- ---------------------------------------------------------------------------
-- 1. Verification columns
-- ---------------------------------------------------------------------------

alter table public.registration_payments
  add column if not exists ocr_report jsonb not null default '{}'::jsonb,
  add column if not exists ocr_confidence integer
    check (ocr_confidence is null or (ocr_confidence >= 0 and ocr_confidence <= 100)),
  add column if not exists ocr_payment_app text
    check (ocr_payment_app is null or char_length(ocr_payment_app) <= 40),
  add column if not exists ocr_corrections jsonb not null default '{}'::jsonb,
  add column if not exists internal_notes text
    check (internal_notes is null or char_length(internal_notes) <= 2000),
  add column if not exists reupload_requested_at timestamptz;

create index if not exists registration_payments_confidence_idx
  on public.registration_payments(organization_id, ocr_confidence);
create index if not exists registration_payments_submitted_at_idx
  on public.registration_payments(tournament_id, submitted_at desc);

-- ---------------------------------------------------------------------------
-- 2. Audit trail / timeline
-- ---------------------------------------------------------------------------

create table if not exists public.registration_payment_events (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.registration_payments(id) on delete cascade,
  registration_id uuid not null references public.registrations(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_type text not null check (char_length(event_type) between 1 and 64),
  from_status public.payment_status,
  to_status public.payment_status,
  actor_id uuid references auth.users(id) on delete set null,
  note text check (note is null or char_length(note) <= 2000),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists registration_payment_events_payment_idx
  on public.registration_payment_events(payment_id, created_at desc);
create index if not exists registration_payment_events_org_idx
  on public.registration_payment_events(organization_id);

grant select on public.registration_payment_events to authenticated;
grant all on public.registration_payment_events to service_role;

alter table public.registration_payment_events enable row level security;

drop policy if exists "registration_payment_events_select" on public.registration_payment_events;
create policy "registration_payment_events_select" on public.registration_payment_events
  for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));

-- ---------------------------------------------------------------------------
-- 3. Read: one page of the organizer payment inbox
-- ---------------------------------------------------------------------------

create or replace function public.organizer_payment_stats(_tournament_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'pending', count(*) filter (where p.status = 'pending_verification'),
    'approved', count(*) filter (where p.status = 'approved'),
    'rejected', count(*) filter (where p.status = 'rejected'),
    'needs_reupload', count(*) filter (where p.status = 'submitted'),
    'total', count(*)
  )
  from public.registration_payments p
  where p.tournament_id = _tournament_id;
$$;

revoke all on function public.organizer_payment_stats(uuid) from public;
grant execute on function public.organizer_payment_stats(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Write: the single decision path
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
         -- A re-upload request clears the stale proof so the existing public
         -- upload path resumes from a clean slate.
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

  return jsonb_build_object(
    'payment_id', pay.id,
    'from_status', pay.status,
    'to_status', target
  );
end;
$$;

revoke all on function public.organizer_decide_payment(uuid, text, text) from public;
grant execute on function public.organizer_decide_payment(uuid, text, text)
  to authenticated, service_role;

-- Down:
-- drop function if exists public.organizer_decide_payment(uuid, text, text);
-- drop function if exists public.organizer_payment_stats(uuid);
-- drop table if exists public.registration_payment_events;
-- alter table public.registration_payments
--   drop column if exists ocr_report,
--   drop column if exists ocr_confidence,
--   drop column if exists ocr_payment_app,
--   drop column if exists ocr_corrections,
--   drop column if exists internal_notes,
--   drop column if exists reupload_requested_at;
