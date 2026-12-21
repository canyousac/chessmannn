-- Migration: 0025 - payment foundation (Phase 3.1 / ADR-0028)
-- Purpose: the payment provider vocabulary and the per-organization payment
--          configuration ("where the money goes").
--
-- Additive only. No existing table, column, policy or grant is modified.
-- Registration remains the intake authority; payment is a separate fact
-- attached to a registration by migration 0027.
--
-- Reserved values, so later phases need no enum migration:
--   payment_provider: 'phonepe', 'razorpay', 'cashfree', 'bank_transfer',
--                     'upi_intent' (only 'qr_upi' is implemented in Phase 3)
--   payment_ocr_status: everything except 'skipped' (OCR phase)

-- ---------------------------------------------------------------------------
-- 1. Vocabulary
-- ---------------------------------------------------------------------------

create type public.payment_provider as enum (
  'qr_upi',
  'bank_transfer',
  'upi_intent',
  'phonepe',
  'razorpay',
  'cashfree'
);

create type public.payment_method as enum (
  'upi_qr',
  'bank_transfer',
  'upi_intent',
  'gateway'
);

-- Mirrors src/lib/payment/status.ts. 'approved' / 'rejected' are only written
-- by the Phase 3.2 organizer verification path.
create type public.payment_status as enum (
  'submitted',
  'pending_verification',
  'approved',
  'rejected'
);

-- Reserved for the OCR phase.
create type public.payment_ocr_status as enum (
  'skipped',
  'pending',
  'succeeded',
  'failed'
);

-- ---------------------------------------------------------------------------
-- 2. Organization payment configuration
-- ---------------------------------------------------------------------------

create table public.organization_payment_methods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- Display name on the payment screen; defaults to the organization name but
  -- academies frequently collect under a different legal/brand name.
  organization_name text not null check (char_length(organization_name) between 1 and 160),
  provider public.payment_provider not null default 'qr_upi',
  method public.payment_method not null default 'upi_qr',
  -- Storage object path in the public `payment-qr` bucket. Never a data URL.
  qr_image_path text check (qr_image_path is null or char_length(qr_image_path) <= 512),
  upi_id text check (upi_id is null or char_length(upi_id) <= 120),
  account_holder_name text check (account_holder_name is null or char_length(account_holder_name) <= 120),
  instructions text check (instructions is null or char_length(instructions) <= 2000),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A QR configuration must give the payer something to act on. Mirrors
  -- validateOrganizationPaymentMethod() in src/lib/payment/settings.ts.
  constraint organization_payment_methods_target_required check (
    method <> 'upi_qr' or qr_image_path is not null or upi_id is not null
  )
);

create index organization_payment_methods_org_idx
  on public.organization_payment_methods(organization_id);

-- "Only one active payment configuration initially" (Phase 3.1 scope).
create unique index organization_payment_methods_one_active
  on public.organization_payment_methods(organization_id)
  where active;

grant select, insert, update, delete on public.organization_payment_methods to authenticated;
grant all on public.organization_payment_methods to service_role;
-- Intentionally NO grant to anon: the public payment screen reads this table
-- through the SECURITY DEFINER function added in migration 0027, which
-- projects only the fields a payer needs.

alter table public.organization_payment_methods enable row level security;

create policy "organization_payment_methods_select" on public.organization_payment_methods
  for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));
create policy "organization_payment_methods_insert" on public.organization_payment_methods
  for insert to authenticated
  with check (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));
create policy "organization_payment_methods_update" on public.organization_payment_methods
  for update to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));
create policy "organization_payment_methods_delete" on public.organization_payment_methods
  for delete to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

create trigger trg_organization_payment_methods_updated_at
  before update on public.organization_payment_methods
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. QR image bucket (public read, same pattern as organization-logos)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('payment-qr', 'payment-qr', true)
on conflict (id) do nothing;

-- The QR code is shown to anonymous payers.
create policy "payment_qr_public_read" on storage.objects for select
  using (bucket_id = 'payment-qr');

create policy "payment_qr_insert_admin" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'payment-qr'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );

create policy "payment_qr_update_admin" on storage.objects for update to authenticated
  using (
    bucket_id = 'payment-qr'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );

create policy "payment_qr_delete_admin" on storage.objects for delete to authenticated
  using (
    bucket_id = 'payment-qr'
    and public.is_org_member((storage.foldername(name))[1]::uuid, 'admin')
  );

-- Down:
-- drop policy if exists "payment_qr_delete_admin" on storage.objects;
-- drop policy if exists "payment_qr_update_admin" on storage.objects;
-- drop policy if exists "payment_qr_insert_admin" on storage.objects;
-- drop policy if exists "payment_qr_public_read" on storage.objects;
-- delete from storage.buckets where id = 'payment-qr';
-- drop table if exists public.organization_payment_methods;
-- drop type if exists public.payment_ocr_status;
-- drop type if exists public.payment_status;
-- drop type if exists public.payment_method;
-- drop type if exists public.payment_provider;
