-- Phase 9.1 — PayU provider foundation.
-- Adds 'payu' to the existing payment_provider enum. No new tables: PayU reuses
-- registration_payments / registration_payment_events like every provider.
alter type public.payment_provider add value if not exists 'payu';
