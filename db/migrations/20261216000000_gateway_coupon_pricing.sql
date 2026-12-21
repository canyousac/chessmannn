-- Day 3 — server-derived coupon pricing for hosted payment gateways.
-- This migration is intentionally supplied for manual application by the project owner.

begin;

alter table public.registration_payments
  add column original_amount numeric(10, 2)
    check (original_amount is null or (original_amount > 0 and original_amount <= 1000000)),
  add column coupon_discount numeric(10, 2) not null default 0
    check (coupon_discount >= 0 and coupon_discount <= 1000000),
  add column coupon_code text
    check (coupon_code is null or char_length(coupon_code) between 1 and 64),
  add constraint registration_payments_coupon_total_check
    check (original_amount is null or amount = original_amount - coupon_discount);

-- Preserve the existing intent/locking/idempotency behavior, then apply the
-- configured coupon under the same transaction and registration lock. The
-- browser supplies only the entered code; the stored form settings and fee are
-- the source of truth. A NULL code with reuse_saved_coupon=true is a resume.
create or replace function public.gateway_prepare_payment_intent_with_coupon(
  _registration_token text,
  _provider public.payment_provider,
  _coupon_code text,
  _reuse_saved_coupon boolean
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  intent jsonb;
  reg public.registrations;
  frm public.registration_forms;
  settings public.tournament_payment_settings;
  pay public.registration_payments;
  selected_code text;
  saved_code text;
  base_amount numeric(10, 2);
  discount_amount numeric(10, 2) := 0;
  payable_amount numeric(10, 2);
  attempt_started boolean := false;
begin
  if _coupon_code is not null and char_length(btrim(_coupon_code)) > 64 then
    raise exception 'PAYMENT_COUPON_INVALID';
  end if;

  intent := public.gateway_prepare_payment_intent(_registration_token, _provider);
  if intent ->> 'action' = 'already_paid' then
    return intent;
  end if;

  select * into reg
    from public.registrations
   where public_token = _registration_token
   for update;
  if not found or reg.deleted_at is not null then
    raise exception 'PAYMENT_REGISTRATION_NOT_FOUND';
  end if;

  select * into pay
    from public.registration_payments
   where id = (intent ->> 'payment_id')::uuid
   for update;
  if not found then
    raise exception 'PAYMENT_NOT_REQUIRED';
  end if;

  if pay.attempt_count is not null then
    select exists (
      select 1
        from public.registration_payment_attempts a
       where a.payment_id = pay.id
         and a.attempt = pay.attempt_count
         and a.checkout_started_at is not null
    ) into attempt_started;
  end if;

  saved_code := pay.coupon_code;
  if pay.provider_order_id is not null or attempt_started or intent ->> 'action' = 'reused_locked' then
    if not coalesce(_reuse_saved_coupon, false)
       and upper(btrim(coalesce(_coupon_code, ''))) <> upper(coalesce(saved_code, '')) then
      raise exception 'PAYMENT_COUPON_LOCKED';
    end if;
    return intent || jsonb_build_object(
      'original_amount', coalesce(pay.original_amount, pay.amount),
      'coupon_discount', coalesce(pay.coupon_discount, 0),
      'coupon_code', pay.coupon_code
    );
  end if;

  settings := public.resolve_registration_payment_settings(reg);
  base_amount := round(settings.entry_fee, 2);
  if base_amount <= 0 or base_amount > 1000000 then
    raise exception 'PAYMENT_NOT_REQUIRED';
  end if;

  selected_code := case
    when coalesce(_reuse_saved_coupon, false) then nullif(btrim(saved_code), '')
    else nullif(btrim(_coupon_code), '')
  end;

  if selected_code is not null then
    if reg.form_id is null then
      raise exception 'PAYMENT_COUPON_INVALID';
    end if;
    select * into frm
      from public.registration_forms
     where id = reg.form_id;
    if not found
       or frm.status <> 'published'
       or frm.coupon_enabled is distinct from true
       or nullif(btrim(frm.coupon_code), '') is null
       or upper(btrim(selected_code)) <> upper(btrim(frm.coupon_code))
       or frm.coupon_discount is null then
      raise exception 'PAYMENT_COUPON_INVALID';
    end if;

    discount_amount := round(frm.coupon_discount, 2);
    if discount_amount <= 0 or discount_amount >= base_amount then
      raise exception 'PAYMENT_COUPON_INVALID';
    end if;
    selected_code := btrim(frm.coupon_code);
  end if;

  payable_amount := base_amount - discount_amount;
  if payable_amount <= 0 then
    raise exception 'PAYMENT_COUPON_INVALID';
  end if;

  update public.registration_payments
     set amount = payable_amount,
         original_amount = base_amount,
         coupon_discount = discount_amount,
         coupon_code = selected_code,
         currency = upper(coalesce(settings.currency, 'INR')),
         updated_at = now()
   where id = pay.id
   returning * into pay;

  update public.registration_payment_attempts
     set amount = payable_amount,
         currency = pay.currency,
         updated_at = now()
   where payment_id = pay.id
     and attempt = pay.attempt_count
     and checkout_started_at is null;

  insert into public.registration_payment_events (
    payment_id, registration_id, organization_id, event_type,
    from_status, to_status, provider, processing_status, processed_at, payload
  ) values (
    pay.id, pay.registration_id, pay.organization_id, 'gateway_coupon_priced',
    pay.status, pay.status, pay.provider, 'processed', now(),
    jsonb_build_object(
      'original_amount', base_amount,
      'coupon_discount', discount_amount,
      'coupon_code', selected_code,
      'payable_amount', payable_amount,
      'attempt', pay.attempt_count
    )
  );

  return intent || jsonb_build_object(
    'amount', pay.amount,
    'currency', pay.currency,
    'original_amount', pay.original_amount,
    'coupon_discount', pay.coupon_discount,
    'coupon_code', pay.coupon_code
  );
end;
$$;

revoke all on function public.gateway_prepare_payment_intent_with_coupon(
  text, public.payment_provider, text, boolean
) from public;
grant execute on function public.gateway_prepare_payment_intent_with_coupon(
  text, public.payment_provider, text, boolean
) to service_role;

notify pgrst, 'reload schema';

commit;
