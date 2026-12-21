-- Migration: 0027 - registration payments (Phase 3.1 / ADR-0028)
-- Purpose: the payment fact attached to a registration, the private proof
--          bucket, and the two anonymous SECURITY DEFINER entry points the
--          public payment step uses.
--
-- Additive only. The Phase 2 registration write path is NOT modified: a
-- registration is still created as `pending`/`waitlisted` by
-- public_submit_registration. Payment is recorded afterwards, and the reserved
-- `payment_pending` registration status is only used when the form opted into
-- approval_mode = 'on_payment'.
--
-- SECURITY MODEL (same pattern as ADR-0014 / public_registration_view):
--   * public.registration_payments carries no PII beyond a free-text note and
--     keeps NO grant to `anon`.
--   * Anonymous callers reach exactly two functions:
--       public_payment_context      — what to pay, to whom, and current state
--       public_submit_payment_proof — the single anonymous payment write path
--   * Both are keyed by the registration's unguessable public_token.
--   * Screenshots live in a PRIVATE bucket. Anonymous upload is allowed only
--     under `<organization_id>/<registration_public_token>/`, verified by a
--     definer helper; anonymous read/list is not granted at all.
--
-- Reserved for the OCR phase: ocr_status, ocr_payload, ocr_amount, ocr_utr.
-- Reserved for the Phase 3.2 verification phase: verified_by, verified_at,
-- verification_note.

-- ---------------------------------------------------------------------------
-- 1. The payment fact
-- ---------------------------------------------------------------------------

create table public.registration_payments (
  id uuid primary key default gen_random_uuid(),
  -- One payment record per registration in Phase 3. A history of attempts is
  -- already available through public.registration_events.
  registration_id uuid not null unique references public.registrations(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  organization_payment_method_id uuid
    references public.organization_payment_methods(id) on delete set null,
  provider public.payment_provider not null default 'qr_upi',
  method public.payment_method not null default 'upi_qr',
  status public.payment_status not null default 'submitted',
  amount numeric(10, 2) not null check (amount >= 0 and amount <= 1000000),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  -- Player-supplied proof.
  screenshot_path text check (screenshot_path is null or char_length(screenshot_path) <= 512),
  screenshot_uploaded_at timestamptz,
  utr text check (utr is null or utr ~ '^[A-Z0-9]{6,32}$'),
  notes text check (notes is null or char_length(notes) <= 1000),
  submitted_at timestamptz not null default now(),
  -- Reserved: Phase 3.2 organizer verification.
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  verification_note text check (verification_note is null or char_length(verification_note) <= 1000),
  -- Reserved: OCR phase. Nothing writes anything but 'skipped' in Phase 3.1.
  ocr_status public.payment_ocr_status not null default 'skipped',
  ocr_payload jsonb not null default '{}'::jsonb,
  ocr_amount numeric(10, 2) check (ocr_amount is null or ocr_amount >= 0),
  ocr_utr text check (ocr_utr is null or char_length(ocr_utr) <= 32),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A proof-bearing payment must carry the upload timestamp with it.
  constraint registration_payments_screenshot_stamp check (
    (screenshot_path is null) = (screenshot_uploaded_at is null)
  )
);

create index registration_payments_org_status_idx
  on public.registration_payments(organization_id, status);
create index registration_payments_tournament_status_idx
  on public.registration_payments(tournament_id, status);
-- A UTR is a bank reference: duplicates inside one organization are a red flag.
create unique index registration_payments_org_utr_unique
  on public.registration_payments(organization_id, utr)
  where utr is not null;

grant select, insert, update, delete on public.registration_payments to authenticated;
grant all on public.registration_payments to service_role;
-- Intentionally NO grant to anon: definer-function access only.

alter table public.registration_payments enable row level security;

create policy "registration_payments_select" on public.registration_payments
  for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "registration_payments_insert" on public.registration_payments
  for insert to authenticated
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "registration_payments_update" on public.registration_payments
  for update to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "registration_payments_delete" on public.registration_payments
  for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

create trigger trg_registration_payments_updated_at
  before update on public.registration_payments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Private proof bucket
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-proofs',
  'payment-proofs',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do nothing;

-- Definer helper: is this object path a legitimate proof slot?
-- `<organization_id>/<registration_public_token>/<file>`. Anonymous callers
-- cannot read public.registrations, so the check must run as the owner.
create or replace function public.payment_proof_path_allowed(_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.registrations r
    where array_length(storage.foldername(_name), 1) >= 2
      and r.public_token = (storage.foldername(_name))[2]
      and r.organization_id::text = (storage.foldername(_name))[1]
  );
$$;

revoke all on function public.payment_proof_path_allowed(text) from public;
grant execute on function public.payment_proof_path_allowed(text)
  to anon, authenticated, service_role;

-- Anonymous registrants may only write into their own unguessable slot.
create policy "payment_proofs_anon_insert" on storage.objects for insert to anon
  with check (bucket_id = 'payment-proofs' and public.payment_proof_path_allowed(name));

create policy "payment_proofs_authenticated_insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'payment-proofs'
    and (
      public.payment_proof_path_allowed(name)
      or public.is_org_member((storage.foldername(name))[1]::uuid, 'member')
    )
  );

-- Organizers read proofs for their own organization. No anon SELECT, no
-- public URL: the organizer UI uses a signed URL (Phase 3.2).
create policy "payment_proofs_org_read" on storage.objects for select to authenticated
  using (
    bucket_id = 'payment-proofs'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'member')
  );

create policy "payment_proofs_org_delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'payment-proofs'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );

-- ---------------------------------------------------------------------------
-- 3. Read: what does this registrant owe, and to whom?
-- ---------------------------------------------------------------------------

create or replace function public.public_payment_context(_registration_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  reg public.registrations;
  frm public.registration_forms;
  settings public.tournament_payment_settings;
  pm public.organization_payment_methods;
  pay public.registration_payments;
  org_name text;
  tournament_name text;
begin
  select * into reg from public.registrations
    where public_token = _registration_token;
  if not found then
    raise exception 'PAYMENT_REGISTRATION_NOT_FOUND';
  end if;

  select * into frm from public.registration_forms where id = reg.form_id;
  select name into org_name from public.organizations where id = reg.organization_id;
  select name into tournament_name from public.tournaments where id = reg.tournament_id;

  if reg.tournament_id is not null then
    select * into settings from public.tournament_payment_settings
      where tournament_id = reg.tournament_id;
  end if;

  if settings.id is not null and settings.provider is not null then
    select * into pm from public.organization_payment_methods
      where organization_id = reg.organization_id
        and active
        and provider = settings.provider
      limit 1;
  end if;

  select * into pay from public.registration_payments where registration_id = reg.id;

  return jsonb_build_object(
    'registration', jsonb_build_object(
      'reference', upper(substr(reg.public_token, 1, 8)),
      'status', reg.status,
      'tournament_name', tournament_name,
      'approval_mode', frm.approval_mode
    ),
    'settings', case when settings.id is null then null else jsonb_build_object(
      'provider', settings.provider,
      'entry_fee', settings.entry_fee,
      'currency', settings.currency,
      'custom_instructions', settings.custom_instructions,
      'allow_free_registration', settings.allow_free_registration
    ) end,
    'method', case when pm.id is null then null else jsonb_build_object(
      'id', pm.id,
      'organization_name', pm.organization_name,
      'provider', pm.provider,
      'method', pm.method,
      'qr_image_path', pm.qr_image_path,
      'upi_id', pm.upi_id,
      'account_holder_name', pm.account_holder_name,
      'instructions', pm.instructions,
      'active', pm.active
    ) end,
    'payment', case when pay.id is null then null else jsonb_build_object(
      'status', pay.status,
      'amount', pay.amount,
      'currency', pay.currency,
      'utr', pay.utr,
      'has_screenshot', pay.screenshot_path is not null,
      'submitted_at', pay.submitted_at
    ) end,
    'organization', jsonb_build_object('id', reg.organization_id, 'name', org_name),
    'upload_prefix', reg.organization_id || '/' || reg.public_token
  );
end;
$$;

revoke all on function public.public_payment_context(text) from public;
grant execute on function public.public_payment_context(text)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Write: the single anonymous payment path
-- ---------------------------------------------------------------------------

create or replace function public.public_submit_payment_proof(
  _registration_token text,
  _screenshot_path text,
  _utr text default null,
  _notes text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  reg public.registrations;
  frm public.registration_forms;
  settings public.tournament_payment_settings;
  pm public.organization_payment_methods;
  existing public.registration_payments;
  next_status public.payment_status;
  new_registration_status public.registration_status;
  result public.registration_payments;
begin
  select * into reg from public.registrations
    where public_token = _registration_token
    for update;
  if not found then
    raise exception 'PAYMENT_REGISTRATION_NOT_FOUND';
  end if;

  select * into frm from public.registration_forms where id = reg.form_id;

  -- A decided registration no longer accepts payment proof.
  if reg.status not in ('pending', 'payment_pending', 'waitlisted') then
    raise exception 'PAYMENT_REGISTRATION_CLOSED';
  end if;

  if reg.tournament_id is not null then
    select * into settings from public.tournament_payment_settings
      where tournament_id = reg.tournament_id;
  end if;

  -- Amount and provider are resolved server-side from the tournament settings:
  -- a tampered client cannot claim a discount.
  if settings.id is null or settings.entry_fee = 0 or settings.provider is null then
    raise exception 'PAYMENT_NOT_REQUIRED';
  end if;

  select * into pm from public.organization_payment_methods
    where organization_id = reg.organization_id
      and active
      and provider = settings.provider
    limit 1;
  if pm.id is null then
    raise exception 'PAYMENT_NOT_CONFIGURED';
  end if;

  if _screenshot_path is null or btrim(_screenshot_path) = '' then
    raise exception 'PAYMENT_PROOF_REQUIRED';
  end if;

  -- The uploaded object must live in this registration's own slot.
  if not public.payment_proof_path_allowed(_screenshot_path)
     or (storage.foldername(_screenshot_path))[2] <> reg.public_token then
    raise exception 'PAYMENT_PROOF_INVALID';
  end if;

  select * into existing from public.registration_payments where registration_id = reg.id;
  if existing.id is not null and existing.status in ('approved', 'rejected') then
    raise exception 'PAYMENT_ALREADY_DECIDED';
  end if;

  -- Mirrors initialPaymentStatus() in src/lib/payment/status.ts.
  next_status := 'pending_verification';

  insert into public.registration_payments (
    registration_id, organization_id, tournament_id, organization_payment_method_id,
    provider, method, status, amount, currency,
    screenshot_path, screenshot_uploaded_at, utr, notes
  ) values (
    reg.id, reg.organization_id, reg.tournament_id, pm.id,
    settings.provider, pm.method, next_status, settings.entry_fee, settings.currency,
    btrim(_screenshot_path), now(), nullif(upper(btrim(coalesce(_utr, ''))), ''),
    nullif(btrim(coalesce(_notes, '')), '')
  )
  on conflict (registration_id) do update set
    organization_payment_method_id = excluded.organization_payment_method_id,
    provider = excluded.provider,
    method = excluded.method,
    status = excluded.status,
    amount = excluded.amount,
    currency = excluded.currency,
    screenshot_path = excluded.screenshot_path,
    screenshot_uploaded_at = excluded.screenshot_uploaded_at,
    utr = coalesce(excluded.utr, public.registration_payments.utr),
    notes = coalesce(excluded.notes, public.registration_payments.notes),
    submitted_at = now()
  returning * into result;

  -- Registration lifecycle: only forms that opted into `on_payment` move into
  -- the reserved `payment_pending` status. Everything else keeps the Phase 2
  -- behaviour untouched.
  new_registration_status := reg.status;
  if frm.approval_mode = 'on_payment' and reg.status = 'pending' then
    update public.registrations
      set status = 'payment_pending'
      where id = reg.id;
    new_registration_status := 'payment_pending';
  end if;

  insert into public.registration_events (
    registration_id, organization_id, event_type, from_status, to_status, payload
  ) values (
    reg.id, reg.organization_id, 'payment_submitted', reg.status, new_registration_status,
    jsonb_build_object(
      'payment_status', result.status,
      'provider', result.provider,
      'amount', result.amount,
      'currency', result.currency,
      'utr', result.utr,
      'has_screenshot', true
    )
  );

  return jsonb_build_object(
    'reference', upper(substr(reg.public_token, 1, 8)),
    'payment_status', result.status,
    'registration_status', new_registration_status,
    'amount', result.amount,
    'currency', result.currency,
    'utr', result.utr,
    'submitted_at', result.submitted_at
  );
end;
$$;

revoke all on function public.public_submit_payment_proof(text, text, text, text) from public;
grant execute on function public.public_submit_payment_proof(text, text, text, text)
  to anon, authenticated, service_role;

-- Down:
-- drop function if exists public.public_submit_payment_proof(text, text, text, text);
-- drop function if exists public.public_payment_context(text);
-- drop policy if exists "payment_proofs_org_delete" on storage.objects;
-- drop policy if exists "payment_proofs_org_read" on storage.objects;
-- drop policy if exists "payment_proofs_authenticated_insert" on storage.objects;
-- drop policy if exists "payment_proofs_anon_insert" on storage.objects;
-- drop function if exists public.payment_proof_path_allowed(text);
-- delete from storage.buckets where id = 'payment-proofs';
-- drop table if exists public.registration_payments;
