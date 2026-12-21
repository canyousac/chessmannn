-- Phase 3.5 follow-up — "Needs re-upload" as a first-class public state.
--
-- Requesting a re-upload already returns the payment to `submitted` and clears
-- the screenshot (20260803001100_payment_verification.sql). Two gaps remain:
--   1. the public payment context did not expose `reupload_requested_at`, so
--      the registrant's page could not tell "never uploaded" from "asked to
--      upload again";
--   2. a fresh upload left the flag set.
-- This migration closes both. No new table, no new workflow, no status enum
-- change: the registration itself stays active throughout.

-- ---------------------------------------------------------------------------
-- 1. Public read: expose the re-upload request timestamp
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
      'submitted_at', pay.submitted_at,
      -- Set only while the organizer is waiting for a replacement screenshot.
      'reupload_requested_at', pay.reupload_requested_at,
      'verification_note', pay.verification_note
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
-- 2. A new screenshot answers the request
-- ---------------------------------------------------------------------------

create or replace function public.clear_payment_reupload_request()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.screenshot_path is not null
     and (old.screenshot_path is null or new.screenshot_path <> old.screenshot_path)
  then
    new.reupload_requested_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists registration_payments_clear_reupload on public.registration_payments;
create trigger registration_payments_clear_reupload
  before update on public.registration_payments
  for each row execute function public.clear_payment_reupload_request();
