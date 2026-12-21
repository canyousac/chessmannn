-- Rollback for 20261109000000_promo_ad_approved_domains.sql.
-- Aborts unchanged if any card points outside uber.com/ubereats.com, since the
-- legacy CHECK constraint cannot represent those rows.
do $$
begin
  if exists (select 1 from public.promo_ads where not public.promo_ad_destination_ok(destination_url)) then
    raise exception 'rollback aborted: promo_ads has destinations outside the legacy Uber-only rule';
  end if;
end $$;

drop policy if exists "promo_ads_public_eligible" on public.promo_ads;
create policy "promo_ads_public_eligible" on public.promo_ads for select to anon, authenticated
  using (
    is_active and cardinality(slots) > 0 and public.promo_ad_slots_ok(slots)
    and public.promo_ad_destination_ok(destination_url) and public.promo_ad_image_ok(image_url)
    and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
  );
drop trigger if exists promo_ads_destination_guard on public.promo_ads;
drop function if exists public.promo_ads_destination_guard();
alter table public.promo_ads add constraint promo_ads_destination_ok
  check (public.promo_ad_destination_ok(destination_url));
drop function if exists public.promo_ad_approved_domain_list();
drop function if exists public.promo_ad_destination_approved(text);
drop function if exists public.promo_ad_destination_host(text);
drop table if exists public.promo_ad_approved_domains;
