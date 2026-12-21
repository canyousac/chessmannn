-- Migration: event-level entry fee (one fee per event registration form).
--
-- WHY:
--   An event registration form charges ONE entry fee for the event, whatever
--   the number of tournaments the event has (including zero) and whatever the
--   participant selects. Until now the public payment path could only resolve
--   money from `public.tournament_payment_settings`, keyed by
--   `registrations.tournament_id`, so an event-level (parent) registration —
--   which has `tournament_id is null` — could never owe anything, and the
--   child rows created per selected tournament would each have carried their
--   own tournament fee.
--
-- WHAT THIS CHANGES:
--   * `public.registration_forms` gains five nullable/defaulted payment
--     columns. Standalone tournament forms ignore them entirely.
--   * One resolver, `public.resolve_registration_payment_settings`, answers
--     "which money settings apply to this registration?":
--       - child of an event registration  -> none (paid once on the parent),
--       - tournament registration         -> tournament_payment_settings
--                                            (unchanged behaviour),
--       - event-level parent              -> the event form's own fee.
--   * The three existing payment entry points are re-created to call that
--     resolver instead of reading tournament settings inline. Their bodies are
--     otherwise unchanged, so standalone tournament payments — manual proof,
--     Cashfree hosted checkout, verification, refunds — behave exactly as
--     before.
--
-- Additive only: no column, constraint, policy, grant or row is dropped and no
-- existing payment row is rewritten.
--
-- Down:
--   Re-apply 20260818000000 (public_payment_context),
--   20260853000000 (public_submit_payment_proof) and
--   20260852000000 (gateway_prepare_payment_intent), then
--   drop function if exists public.resolve_registration_payment_settings(public.registrations);
--   alter table public.registration_forms
--     drop column if exists payment_provider,
--     drop column if exists payment_entry_fee,
--     drop column if exists payment_currency,
--     drop column if exists payment_instructions,
--     drop column if exists payment_allow_free_registration;

-- ---------------------------------------------------------------------------
-- 1. Event-level money settings, stored on the form that owns the event.
-- ---------------------------------------------------------------------------

alter table public.registration_forms
  add column if not exists payment_provider public.payment_provider,
  add column if not exists payment_entry_fee numeric(10, 2) not null default 0
    check (payment_entry_fee >= 0 and payment_entry_fee <= 1000000),
  add column if not exists payment_currency text not null default 'INR'
    check (payment_currency ~ '^[A-Z]{3}$'),
  add column if not exists payment_instructions text
    check (payment_instructions is null or char_length(payment_instructions) <= 2000),
  add column if not exists payment_allow_free_registration boolean not null default false;

-- A paid form must say how it is paid. Mirrors
-- validateTournamentPaymentSettings() in src/lib/payment/settings.ts.
alter table public.registration_forms
  drop constraint if exists registration_forms_payment_provider_required;
alter table public.registration_forms
  add constraint registration_forms_payment_provider_required
  check (payment_entry_fee = 0 or payment_provider is not null);

-- ---------------------------------------------------------------------------
-- 2. The single resolver. Returns a tournament_payment_settings-shaped value so
--    every caller keeps its existing `settings.*` reads.
-- ---------------------------------------------------------------------------

create or replace function public.resolve_registration_payment_settings(
  _registration public.registrations
)
returns public.tournament_payment_settings
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  settings public.tournament_payment_settings;
  frm public.registration_forms;
begin
  -- Child row of an event registration: the event fee is charged ONCE, on the
  -- parent. Selecting several tournaments must never multiply it.
  if _registration.parent_registration_id is not null then
    return null;
  end if;

  -- Standalone tournament registration: unchanged source of truth.
  if _registration.tournament_id is not null then
    select * into settings from public.tournament_payment_settings
      where tournament_id = _registration.tournament_id;
    return settings;
  end if;

  -- Event-level parent registration: the event form owns the one entry fee.
  select * into frm from public.registration_forms where id = _registration.form_id;
  if not found or frm.event_id is null then
    return null;
  end if;

  settings.id := frm.id;
  settings.organization_id := frm.organization_id;
  settings.tournament_id := null;
  settings.provider := frm.payment_provider;
  settings.entry_fee := coalesce(frm.payment_entry_fee, 0);
  settings.currency := coalesce(frm.payment_currency, 'INR');
  settings.custom_instructions := frm.payment_instructions;
  settings.allow_free_registration := coalesce(frm.payment_allow_free_registration, false);
  settings.created_at := frm.created_at;
  settings.updated_at := frm.updated_at;
  return settings;
end;
$$;

revoke all on function public.resolve_registration_payment_settings(public.registrations)
  from public;
grant execute on function public.resolve_registration_payment_settings(public.registrations)
  to service_role;

-- ---------------------------------------------------------------------------
-- 3. Public payment context (body of 20260818000000, resolver swapped in).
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

  -- An event-level registration is named after its event.
  if tournament_name is null and frm.event_id is not null then
    select name into tournament_name from public.events where id = frm.event_id;
  end if;

  settings := public.resolve_registration_payment_settings(reg);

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
      'submitted_at', pay.submitted_at,
      'reupload_requested_at', pay.reupload_requested_at,
      'verification_note', pay.verification_note
    ) end,
    'organization', jsonb_build_object('id', reg.organization_id, 'name', org_name),
    'upload_prefix', reg.organization_id || '/' || reg.public_token
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Manual proof (body of 20260853000000, resolver swapped in).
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

  settings := public.resolve_registration_payment_settings(reg);

  -- Amount and provider are resolved server-side: a tampered client cannot
  -- claim a discount.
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

  -- Hosted-checkout tournaments never accept manual proof.
  if pm.method = 'gateway' then
    raise exception 'PAYMENT_MANUAL_NOT_ALLOWED';
  end if;

  if _screenshot_path is null or btrim(_screenshot_path) = '' then
    raise exception 'PAYMENT_PROOF_REQUIRED';
  end if;

  if not public.payment_proof_path_allowed(_screenshot_path)
     or (storage.foldername(_screenshot_path))[2] <> reg.public_token then
    raise exception 'PAYMENT_PROOF_INVALID';
  end if;

  select * into existing from public.registration_payments where registration_id = reg.id;
  if existing.id is not null and existing.status in ('approved', 'rejected') then
    raise exception 'PAYMENT_ALREADY_DECIDED';
  end if;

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

-- ---------------------------------------------------------------------------
-- 5. Gateway intent (body of 20260852000000, resolver swapped in).
-- ---------------------------------------------------------------------------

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
  frm public.registration_forms;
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

  if reg.status not in ('pending', 'payment_pending', 'waitlisted') then
    raise exception 'PAYMENT_REGISTRATION_CLOSED';
  end if;

  settings := public.resolve_registration_payment_settings(reg);

  if settings.id is null or settings.entry_fee = 0 or settings.provider is null then
    raise exception 'PAYMENT_NOT_REQUIRED';
  end if;
  if settings.provider <> _provider then
    raise exception 'PAYMENT_PROVIDER_MISMATCH';
  end if;

  select name into tournament_name from public.tournaments where id = reg.tournament_id;
  select * into frm from public.registration_forms where id = reg.form_id;
  if tournament_name is null and frm.event_id is not null then
    select name into tournament_name from public.events where id = frm.event_id;
  end if;
  select name into org_name from public.organizations where id = reg.organization_id;

  select * into existing from public.registration_payments
   where registration_id = reg.id
   for update;

  if existing.id is not null then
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
-- 6. Make PostgREST see the five new columns immediately.
--    Without this the API keeps answering
--    "Could not find the 'payment_allow_free_registration' column of
--     'registration_forms' in the schema cache" until the next reload.
-- ---------------------------------------------------------------------------

notify pgrst, 'reload schema';
