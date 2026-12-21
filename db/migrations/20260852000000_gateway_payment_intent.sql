-- Migration: 0074 - gateway payment intent (Cashfree Phase 5)
-- Purpose: the ONE server-to-server entry point that materialises the payment
--          row a hosted-checkout (gateway) order is created against.
--
-- Additive only. No table, column, enum, index, policy, grant, trigger or
-- function defined by an earlier migration is altered or dropped:
--   * the manual qr_upi write path (public.public_submit_payment_proof) and the
--     organizer decision path (public.organizer_decide_payment) are untouched;
--   * every historical manual payment row keeps its provider, status, UTR and
--     screenshot — this migration issues no UPDATE against existing rows;
--   * no new enum value: a gateway intent is `provider = 'cashfree'`,
--     `method = 'gateway'`, `status = 'submitted'` (a payment fact exists, the
--     money has not arrived yet), exactly as declared in src/lib/payment.
--
-- WHY A DATABASE FUNCTION:
--   Creating a gateway order needs a payment row whose amount is server-derived
--   and whose attempt number is unique. That means, in ONE transaction:
--     * lock the registration addressed by its unguessable public token,
--     * refuse a registration that is already decided,
--     * re-derive amount, currency and provider from tournament settings
--       (never from the browser),
--     * reuse the in-flight attempt, or open a NEW attempt after a failure,
--     * leave an audit row in the EXISTING registration_payment_events.
--
-- SECURITY BOUNDARY:
--   SECURITY DEFINER, EXECUTE granted to service_role ONLY (never anon, never
--   authenticated). The participant never calls this: the server function does,
--   with the service role key, after resolving the registration token.
--   The caller supplies no amount, no status, no payment id and no registration
--   id — only the token and the expected provider.
--
-- Down:
--   drop function if exists public.gateway_prepare_payment_intent(text, public.payment_provider);

create or replace function public.gateway_prepare_payment_intent(
  _registration_token text,
  _provider public.payment_provider
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  reg public.registrations;
  settings public.tournament_payment_settings;
  existing public.registration_payments;
  pay public.registration_payments;
  tournament_name text;
  org_name text;
  next_attempt integer;
  action text;
begin
  if _registration_token is null or btrim(_registration_token) = '' then
    raise exception 'PAYMENT_REGISTRATION_NOT_FOUND';
  end if;

  select * into reg from public.registrations
   where public_token = _registration_token
   for update;
  if not found or reg.deleted_at is not null then
    raise exception 'PAYMENT_REGISTRATION_NOT_FOUND';
  end if;

  -- A decided registration no longer accepts money.
  if reg.status not in ('pending', 'payment_pending', 'waitlisted') then
    raise exception 'PAYMENT_REGISTRATION_CLOSED';
  end if;

  if reg.tournament_id is not null then
    select * into settings from public.tournament_payment_settings
      where tournament_id = reg.tournament_id;
  end if;

  -- Amount, currency and provider are resolved server-side. A tampered client
  -- cannot claim a discount or switch provider.
  if settings.id is null or settings.entry_fee = 0 or settings.provider is null then
    raise exception 'PAYMENT_NOT_REQUIRED';
  end if;
  if settings.provider <> _provider then
    raise exception 'PAYMENT_PROVIDER_MISMATCH';
  end if;

  select name into tournament_name from public.tournaments where id = reg.tournament_id;
  select name into org_name from public.organizations where id = reg.organization_id;

  select * into existing from public.registration_payments
   where registration_id = reg.id
   for update;

  if existing.id is not null then
    -- Never repurpose a manual payment record: the historical qr_upi flow keeps
    -- ownership of its own row.
    if existing.provider <> _provider then
      raise exception 'PAYMENT_PROVIDER_MISMATCH';
    end if;

    if existing.status = 'approved' then
      return jsonb_build_object(
        'action', 'already_paid',
        'payment_id', existing.id,
        'payment_status', existing.status,
        'registration_status', reg.status,
        'provider', existing.provider,
        'provider_order_id', existing.provider_order_id,
        'amount', existing.amount,
        'currency', existing.currency,
        'attempt', existing.attempt_count,
        'tournament_name', tournament_name,
        'organization_name', org_name,
        'reference', upper(substr(reg.public_token, 1, 8))
      );
    end if;

    if existing.status = 'rejected' then
      -- A failed / cancelled attempt opens a NEW attempt: a fresh deterministic
      -- order id and idempotency key, so the provider cannot confuse the two.
      if existing.attempt_count >= 50 then
        raise exception 'PAYMENT_ATTEMPT_LIMIT';
      end if;
      next_attempt := existing.attempt_count + 1;
      update public.registration_payments
         set status = 'submitted',
             attempt_count = next_attempt,
             provider_order_id = null,
             provider_payment_id = null,
             provider_idempotency_key = null,
             provider_status = null,
             failure_reason = null,
             paid_at = null,
             amount = settings.entry_fee,
             currency = settings.currency,
             method = 'gateway',
             submitted_at = now(),
             updated_at = now()
       where id = existing.id
      returning * into pay;
      action := 'retry';
    else
      -- In flight: reuse the row (and re-assert the server-derived amount).
      update public.registration_payments
         set amount = settings.entry_fee,
             currency = settings.currency,
             method = 'gateway',
             updated_at = now()
       where id = existing.id
      returning * into pay;
      action := 'reused';
    end if;
  else
    insert into public.registration_payments (
      registration_id, organization_id, tournament_id,
      provider, method, status, amount, currency, attempt_count
    ) values (
      reg.id, reg.organization_id, reg.tournament_id,
      _provider, 'gateway', 'submitted', settings.entry_fee, settings.currency, 1
    )
    returning * into pay;
    action := 'created';
  end if;

  insert into public.registration_payment_events (
    payment_id, registration_id, organization_id, event_type,
    from_status, to_status, provider, processing_status, processed_at, payload
  ) values (
    pay.id, pay.registration_id, pay.organization_id, 'gateway_intent',
    coalesce(existing.status, pay.status), pay.status, _provider, 'processed', now(),
    jsonb_build_object('action', action, 'attempt', pay.attempt_count)
  );

  return jsonb_build_object(
    'action', action,
    'payment_id', pay.id,
    'payment_status', pay.status,
    'registration_status', reg.status,
    'provider', pay.provider,
    'provider_order_id', pay.provider_order_id,
    'amount', pay.amount,
    'currency', pay.currency,
    'attempt', pay.attempt_count,
    'tournament_name', tournament_name,
    'organization_name', org_name,
    'reference', upper(substr(reg.public_token, 1, 8))
  );
end;
$$;

revoke all on function public.gateway_prepare_payment_intent(text, public.payment_provider)
  from public;
grant execute on function public.gateway_prepare_payment_intent(text, public.payment_provider)
  to service_role;

-- ---------------------------------------------------------------------------
-- Read-only snapshot for the reconciliation path (server-to-server).
-- Returns the provider order behind a registration token so the server can ask
-- the provider what really happened. No PII, no credential, service_role only.
-- ---------------------------------------------------------------------------

create or replace function public.gateway_payment_snapshot(
  _registration_token text,
  _provider public.payment_provider
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  reg public.registrations;
  pay public.registration_payments;
begin
  select * into reg from public.registrations where public_token = _registration_token;
  if not found or reg.deleted_at is not null then
    raise exception 'PAYMENT_REGISTRATION_NOT_FOUND';
  end if;

  select * into pay from public.registration_payments
   where registration_id = reg.id and provider = _provider;

  return jsonb_build_object(
    'registration_status', reg.status,
    'payment_id', pay.id,
    'payment_status', pay.status,
    'provider_order_id', pay.provider_order_id,
    'provider_status', pay.provider_status,
    'amount', pay.amount,
    'currency', pay.currency,
    'attempt', pay.attempt_count,
    'paid_at', pay.paid_at,
    'failure_reason', pay.failure_reason
  );
end;
$$;

revoke all on function public.gateway_payment_snapshot(text, public.payment_provider) from public;
grant execute on function public.gateway_payment_snapshot(text, public.payment_provider)
  to service_role;
