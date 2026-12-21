-- Migration: 0079 - registration payment refunds (Phase 8.2)
-- Purpose: persist the Phase 8.1 refund domain model
--          (src/lib/payment/refund.ts) as a SEPARATE sibling fact next to
--          public.registration_payments.
--
-- WHY A SEPARATE TABLE (Phase 8.0 discovery, §3):
--   * a payment may carry MULTIPLE partial refunds and MULTIPLE attempts, so
--     refund state cannot live in columns on the 1:1 payment row;
--   * public.payment_status ('submitted' / 'pending_verification' /
--     'approved' / 'rejected') keeps its exact meaning — a refunded payment
--     stays `approved`, because the money genuinely was collected;
--   * registration status stays independent: a refund never withdraws or
--     cancels a registration.
--
-- SCOPE RULES OBSERVED:
--   * additive only — no existing table, column, constraint, index, policy,
--     grant, trigger or function is altered or dropped;
--   * no UPDATE / DELETE is issued, so no payment or registration row is
--     touched and no manual UPI/QR or Cashfree behaviour changes;
--   * no Cashfree-specific object: the table is provider-generic and stores
--     BOTH provider and method, so a future gateway refund path can refuse a
--     manual payment purely from persisted facts (method <> 'gateway');
--   * no refund state machine in the database. The authoritative transition
--     logic remains src/lib/payment/refund.ts; the constraints below are
--     integrity guards only.
--
-- AUDIT RELATIONSHIP: no second audit system is introduced. Future refund
-- events reuse public.registration_payment_events (event_type + payload +
-- provider + provider_event_id), keyed by the existing payment_id, with the
-- refund id carried in the event payload. No event rows are written here.
--
-- CONCURRENCY: refund rows are the source of truth. Deliberately NO
-- denormalized `refunded_amount` column on registration_payments. Future
-- Phase 8 server logic locks the payment and its refund rows and computes
--   payment.amount - succeeded refunds - in-flight refunds
-- inside one transaction.

-- ---------------------------------------------------------------------------
-- 1. Vocabulary
-- ---------------------------------------------------------------------------
-- The project consistently uses PostgreSQL enums for payment vocabulary
-- (payment_provider / payment_method / payment_status), so the refund
-- lifecycle follows that convention. These values are NOT added to
-- public.payment_status: the two lifecycles stay separate.

do $$
begin
  if not exists (select 1 from pg_type where typname = 'payment_refund_status') then
    create type public.payment_refund_status as enum (
      'requested',
      'processing',
      'succeeded',
      'failed',
      'cancelled'
    );
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 2. The refund fact
-- ---------------------------------------------------------------------------

create table if not exists public.registration_payment_refunds (
  id uuid primary key default gen_random_uuid(),
  -- The refund always belongs to an existing payment.
  payment_id uuid not null
    references public.registration_payments(id) on delete cascade,
  -- Denormalized tenant/scope keys, mirroring registration_payments so that
  -- RLS and organizer lists never need a join. Kept consistent with the
  -- payment row by the server layer (and by the check below).
  registration_id uuid not null references public.registrations(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  -- Existing enums reused: no duplicate provider/method vocabulary.
  provider public.payment_provider not null,
  method public.payment_method not null,
  -- Money follows registration_payments.amount exactly: numeric(10,2), an
  -- exact decimal type with no floating-point arithmetic. The domain layer
  -- computes in integer minor units and persists the exact decimal value.
  amount numeric(10, 2) not null check (amount > 0 and amount <= 1000000),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status public.payment_refund_status not null default 'requested',
  reason text not null check (char_length(reason) between 1 and 1000),
  internal_note text check (internal_note is null or char_length(internal_note) <= 1000),
  requested_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  provider_refund_id text
    check (provider_refund_id is null or char_length(provider_refund_id) between 1 and 128),
  provider_status text check (provider_status is null or char_length(provider_status) <= 64),
  provider_idempotency_key text not null
    check (char_length(provider_idempotency_key) between 1 and 128),
  attempt integer not null default 1 check (attempt >= 1 and attempt <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A manual (non-gateway) refund is recorded, never executed: it can never
  -- carry a provider-issued refund id.
  constraint registration_payment_refunds_manual_has_no_provider_id check (
    method = 'gateway' or provider_refund_id is null
  ),
  -- A decision timestamp only belongs on a terminal refund.
  constraint registration_payment_refunds_decided_at_terminal check (
    decided_at is null or status in ('succeeded', 'failed', 'cancelled')
  )
);

-- ---------------------------------------------------------------------------
-- 3. Idempotency and provider identity
-- ---------------------------------------------------------------------------
-- The uniqueness boundary is the idempotency key (cm_<paymentId>_r<attempt>),
-- NOT the payment: one payment may hold many partial refunds and many
-- attempts, and both a failed attempt #1 and a succeeded attempt #2 must
-- coexist as separate rows.

create unique index if not exists registration_payment_refunds_idempotency_key_unique
  on public.registration_payment_refunds(provider_idempotency_key);

-- Provider refund ids are unique per provider, but NULL until the provider
-- answers — partial index, matching the convention in 20260850000000.
create unique index if not exists registration_payment_refunds_provider_refund_unique
  on public.registration_payment_refunds(provider, provider_refund_id)
  where provider_refund_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Access-pattern indexes
-- ---------------------------------------------------------------------------

-- 1. Refund history for one payment (newest first).
create index if not exists registration_payment_refunds_payment_idx
  on public.registration_payment_refunds(payment_id, created_at desc);
-- 2. Organizer refund list / tenant filtering.
create index if not exists registration_payment_refunds_org_status_idx
  on public.registration_payment_refunds(organization_id, status, created_at desc);
-- 3. Tournament-scoped reconciliation.
create index if not exists registration_payment_refunds_tournament_idx
  on public.registration_payment_refunds(tournament_id, status)
  where tournament_id is not null;
-- 4. Registration-level lookup.
create index if not exists registration_payment_refunds_registration_idx
  on public.registration_payment_refunds(registration_id);
-- 5. In-flight reconciliation sweep (requested/processing backlog).
create index if not exists registration_payment_refunds_in_flight_idx
  on public.registration_payment_refunds(provider, created_at desc)
  where status in ('requested', 'processing');

-- No standalone index on provider or status alone: both are low-cardinality
-- and already lead the composite indexes above.

-- ---------------------------------------------------------------------------
-- 5. Grants / RLS
-- ---------------------------------------------------------------------------
-- Same security posture as public.registration_payments: NO grant to anon, so
-- anonymous callers cannot read or write refunds at all, and participants keep
-- reaching payment state only through the existing SECURITY DEFINER public
-- projection functions.

grant select, insert, update on public.registration_payment_refunds to authenticated;
grant all on public.registration_payment_refunds to service_role;
-- No DELETE grant to authenticated: refunds are financial records.

alter table public.registration_payment_refunds enable row level security;

-- Read: organization members (and platform admins) see only their own
-- organization's refunds. Cross-organization reads are impossible.
create policy "registration_payment_refunds_select" on public.registration_payment_refunds
  for select to authenticated
  using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin'));

-- Write authorization: refund authority is organization admin or higher, which
-- is the existing role model (no new authorization system). Server functions
-- running under service_role remain the intended write path; this policy is
-- the boundary, not a client-write invitation.
create policy "registration_payment_refunds_insert" on public.registration_payment_refunds
  for insert to authenticated
  with check (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

create policy "registration_payment_refunds_update" on public.registration_payment_refunds
  for update to authenticated
  using (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'))
  with check (public.is_org_member(organization_id, 'admin') or public.has_role(auth.uid(), 'admin'));

-- No DELETE policy at all.

create trigger trg_registration_payment_refunds_updated_at
  before update on public.registration_payment_refunds
  for each row execute function public.set_updated_at();

comment on table public.registration_payment_refunds is
  'Refund attempts against a registration payment. Sibling fact: never changes payment or registration status.';
comment on column public.registration_payment_refunds.attempt is
  '1-based attempt number. A retry of a terminal refund is a NEW row with attempt + 1, never an update.';
comment on column public.registration_payment_refunds.provider_idempotency_key is
  'cm_<paymentId>_r<attempt>. Globally unique: the duplicate-refund guard.';

-- Down:
-- drop trigger if exists trg_registration_payment_refunds_updated_at
--   on public.registration_payment_refunds;
-- drop table if exists public.registration_payment_refunds;
-- drop type if exists public.payment_refund_status;
