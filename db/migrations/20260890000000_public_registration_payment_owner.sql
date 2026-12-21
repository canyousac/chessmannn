-- Public status: which registration owns the payment for a given token.
--
-- A tournament entry created by an event registration (child row with
-- parent_registration_id) has no payment of its own: the event fee is charged
-- once, on the parent. The public status page therefore resolves the payment
-- owner's token and reads requirement/state through the EXISTING public
-- payment RPCs with that token. No payment logic is duplicated here, and no
-- payment, registration or entry is created.

create or replace function public.public_registration_payment_token(_token text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(parent.public_token, reg.public_token)
  from public.registrations reg
  left join public.registrations parent on parent.id = reg.parent_registration_id
  where reg.public_token = _token
  limit 1
$$;

revoke all on function public.public_registration_payment_token(text) from public;
grant execute on function public.public_registration_payment_token(text)
  to anon, authenticated, service_role;
