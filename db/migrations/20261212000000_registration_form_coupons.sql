-- Day 1: organizer-side coupon configuration on registration forms.
-- This migration is additive. It does not change checkout or payment logic.

alter table public.registration_forms
  add column if not exists coupon_enabled boolean not null default false,
  add column if not exists coupon_code text,
  add column if not exists coupon_discount numeric(10, 2);

alter table public.registration_forms
  add constraint registration_forms_coupon_discount_range
    check (coupon_discount is null or (coupon_discount > 0 and coupon_discount <= 1000000)),
  add constraint registration_forms_coupon_configuration_valid
    check (
      not coupon_enabled
      or (
        coupon_code is not null
        and char_length(btrim(coupon_code)) between 1 and 64
        and coupon_discount is not null
        and coupon_discount > 0
      )
    );

comment on column public.registration_forms.coupon_enabled is
  'Organizer-side coupon configuration flag; participant redemption is not implemented here.';
comment on column public.registration_forms.coupon_code is
  'Organizer-configured coupon code for the registration form.';
comment on column public.registration_forms.coupon_discount is
  'Fixed organizer-configured coupon discount amount.';