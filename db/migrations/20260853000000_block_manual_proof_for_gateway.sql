-- Phase 6.3 P0 #1 — server-side isolation of the manual proof path.
--
-- `public.public_submit_payment_proof` is an ANONYMOUS endpoint. Until now it
-- re-derived the provider from the tournament settings but never rejected a
-- gateway (Cashfree) tournament, so a crafted request could create a
-- pending-verification manual payment on a hosted-checkout tournament.
--
-- This migration re-creates the function with one added guard, placed BEFORE
-- any write: when the resolved organization payment method settles through a
-- gateway, the call raises PAYMENT_MANUAL_NOT_ALLOWED. Nothing is inserted,
-- no payment status changes, no registration_events row is written and the
-- payment never enters the organizer's manual verification queue.
--
-- Manual (`upi_qr` / `bank_transfer` / `upi_intent`) behaviour is byte-for-byte
-- the body that shipped in 20260803001000_registration_payments.sql.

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

  -- Phase 6.3 P0 #1 — hosted-checkout tournaments never accept manual proof.
  -- This is the mandatory guard: the endpoint is anonymous, so the TypeScript
  -- pre-flight check cannot be the security boundary.
  if pm.method = 'gateway' then
    raise exception 'PAYMENT_MANUAL_NOT_ALLOWED';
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
-- Re-apply the body from 20260803001000_registration_payments.sql (without the
-- PAYMENT_MANUAL_NOT_ALLOWED guard).
