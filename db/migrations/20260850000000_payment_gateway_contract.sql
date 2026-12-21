-- Migration: 0072 - payment gateway contract (Cashfree Phase 1)
-- Purpose: make the EXISTING payment tables able to represent a hosted-checkout
--          (gateway) payment order and a provider webhook event. Preparation
--          only: no provider is enabled, no credential is stored, no Cashfree
--          API is called, and no participant-facing behaviour changes.
--
-- WHY THIS MIGRATION IS NECESSARY (inspection result):
--   public.registration_payments already carries registration_id,
--   organization_id, tournament_id, provider, method, status, amount, currency,
--   created_at and updated_at, so the order model mostly exists. What is
--   genuinely absent is any provider-side identity or replay protection:
--     * no provider order id
--     * no provider payment id
--     * no order-creation idempotency key
--     * no attempt counter (the table is 1:1 with a registration)
--     * no settlement timestamp / failure reason
--   public.registration_payment_events already stores event_type, from/to
--   status, actor, note, payload and created_at, but has no provider, no
--   provider event id, and no processing state — so a duplicate webhook could
--   not be detected and a failed webhook could not be retried.
--
-- SCOPE RULES OBSERVED:
--   * additive only — no column, constraint, policy, grant, trigger or
--     function defined by an earlier migration is altered or dropped;
--   * every new column is NULLable (or has a default that describes existing
--     rows truthfully), so every historical manual qr_upi payment, its UTR,
--     its screenshot path and its status remain valid and untouched;
--   * no existing row is rewritten — this migration issues no UPDATE/DELETE;
--   * no enum value is added: the gateway lifecycle maps onto the existing
--     payment_status values (see src/lib/payment/gateway.ts):
--         created/pending -> pending_verification
--         paid            -> approved   (terminal; repeated success is a no-op)
--         failed/cancel   -> rejected   (retry via the existing `resubmit`)
--   * RLS stays exactly as defined in 20260803001000 / 20260803001100 /
--     20260812000000. anon still has NO grant on either table.
--
-- ROLLBACK: every object created here is additive; the down statements at the
-- bottom drop only what this file creates. Dropping them cannot lose manual
-- payment data because no manual path writes these columns.

-- ---------------------------------------------------------------------------
-- 1. Gateway order identity on the existing payment fact
-- ---------------------------------------------------------------------------

alter table public.registration_payments
  -- Chess Manager-issued, provider-facing order id for the current attempt.
  add column if not exists provider_order_id text
    check (provider_order_id is null or char_length(provider_order_id) between 1 and 128),
  -- The provider's own payment identifier (e.g. a gateway payment id).
  add column if not exists provider_payment_id text
    check (provider_payment_id is null or char_length(provider_payment_id) between 1 and 128),
  -- Raw provider status string, kept verbatim for support and debugging.
  add column if not exists provider_status text
    check (provider_status is null or char_length(provider_status) <= 64),
  -- Order-creation replay guard. One key per attempt.
  add column if not exists provider_idempotency_key text
    check (provider_idempotency_key is null or char_length(provider_idempotency_key) between 1 and 128),
  -- Attempt number for this registration's payment. Manual payments stay at 1;
  -- a future gateway retry increments it server-side, so attempt 1 (failed) and
  -- attempt 2 (successful) never require a second registration.
  add column if not exists attempt_count integer not null default 1
    check (attempt_count >= 1 and attempt_count <= 50),
  -- When the provider confirmed settlement (never set by the manual path).
  add column if not exists paid_at timestamptz,
  add column if not exists failure_reason text
    check (failure_reason is null or char_length(failure_reason) <= 500);

-- IDEMPOTENCY (database-enforced, not client-enforced):
--   * one provider order id per provider  -> duplicate order creation fails
--   * one provider payment id per provider -> duplicate capture fails
--   * one order-creation idempotency key   -> a retried create is rejected
-- Partial indexes, so the historical manual rows (all NULL here) are unaffected.
create unique index if not exists registration_payments_provider_order_unique
  on public.registration_payments(provider, provider_order_id)
  where provider_order_id is not null;

create unique index if not exists registration_payments_provider_payment_unique
  on public.registration_payments(provider, provider_payment_id)
  where provider_payment_id is not null;

create unique index if not exists registration_payments_idempotency_key_unique
  on public.registration_payments(provider_idempotency_key)
  where provider_idempotency_key is not null;

-- A settlement timestamp is only meaningful once the payment is approved.
-- Written as NOT VALID so the constraint governs new writes without scanning
-- or invalidating any historical row.
alter table public.registration_payments
  drop constraint if exists registration_payments_paid_at_requires_approved;
alter table public.registration_payments
  add constraint registration_payments_paid_at_requires_approved
  check (paid_at is null or status = 'approved') not valid;

comment on column public.registration_payments.provider_order_id is
  'Provider-facing order id for the current attempt. NULL for manual payments.';
comment on column public.registration_payments.attempt_count is
  'Gateway attempt number. Manual payments remain at 1.';

-- ---------------------------------------------------------------------------
-- 2. Provider webhook events on the existing payment event table
-- ---------------------------------------------------------------------------
-- registration_payment_events remains the single payment audit/timeline table.
-- No separate webhook_events table is introduced.

alter table public.registration_payment_events
  -- Which provider produced this event. NULL = an internal/manual audit entry,
  -- which is exactly what every historical row is.
  add column if not exists provider public.payment_provider,
  -- Provider-issued event id: the webhook de-duplication key.
  add column if not exists provider_event_id text
    check (provider_event_id is null or char_length(provider_event_id) between 1 and 128),
  -- Processing state of an inbound provider event. Existing rows are internal
  -- audit entries that were written after the fact, so 'processed' describes
  -- them truthfully and no historical row changes meaning.
  add column if not exists processing_status text not null default 'processed'
    check (processing_status in ('received', 'processed', 'failed', 'ignored')),
  add column if not exists processed_at timestamptz,
  add column if not exists error_message text
    check (error_message is null or char_length(error_message) <= 1000);

-- One row per provider event id: a redelivered webhook cannot be processed
-- twice, and a repeated success notification cannot double-approve a payment.
create unique index if not exists registration_payment_events_provider_event_unique
  on public.registration_payment_events(provider, provider_event_id)
  where provider_event_id is not null;

-- Retry/backlog lookup for unprocessed provider events.
create index if not exists registration_payment_events_unprocessed_idx
  on public.registration_payment_events(provider, created_at desc)
  where provider_event_id is not null and processing_status in ('received', 'failed');

comment on column public.registration_payment_events.provider_event_id is
  'Provider-issued webhook event id. Unique per provider; NULL for internal audit rows.';

-- ---------------------------------------------------------------------------
-- 3. Grants / RLS
-- ---------------------------------------------------------------------------
-- Deliberately unchanged. Both tables already grant to authenticated (SELECT
-- plus the writes each policy allows) and ALL to service_role, and neither
-- grants anything to anon. Column-level grants are not in use, so the additive
-- columns inherit the existing table grants. Future webhook processing runs
-- server-side under service_role, which is already covered.

-- Down:
-- drop index if exists public.registration_payment_events_unprocessed_idx;
-- drop index if exists public.registration_payment_events_provider_event_unique;
-- alter table public.registration_payment_events
--   drop column if exists error_message,
--   drop column if exists processed_at,
--   drop column if exists processing_status,
--   drop column if exists provider_event_id,
--   drop column if exists provider;
-- alter table public.registration_payments
--   drop constraint if exists registration_payments_paid_at_requires_approved;
-- drop index if exists public.registration_payments_idempotency_key_unique;
-- drop index if exists public.registration_payments_provider_payment_unique;
-- drop index if exists public.registration_payments_provider_order_unique;
-- alter table public.registration_payments
--   drop column if exists failure_reason,
--   drop column if exists paid_at,
--   drop column if exists attempt_count,
--   drop column if exists provider_idempotency_key,
--   drop column if exists provider_status,
--   drop column if exists provider_payment_id,
--   drop column if exists provider_order_id;
