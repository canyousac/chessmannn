-- Migration: full-page campaigns accept any valid public https destination.
-- Floating promo_ads keep public.promo_ad_destination_ok (Uber-only); this
-- file does not touch promo_ads, its constraint, or its functions.
-- Mirrors isCampaignDestinationOk in src/lib/ads/campaigns.ts. Safe to re-run.

-- https only; host is >= 2 DNS labels (no userinfo, no IP literal, no
-- leading/trailing hyphens), alphabetic or punycode TLD, optional port, then
-- path/query/fragment or end. No whitespace or backslashes.
create or replace function public.promo_campaign_destination_ok(_url text)
returns boolean language sql immutable strict set search_path = pg_catalog as $$
  select char_length(_url) <= 2048
     and _url !~ '[[:space:]\\]'
     and _url ~* '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,59})(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
$$;

alter table public.promo_campaigns drop constraint if exists promo_campaigns_destination_ok;
alter table public.promo_campaigns add constraint promo_campaigns_destination_ok
  check (public.promo_campaign_destination_ok(destination_url));

create or replace function public.live_promo_campaigns()
returns table (
  id uuid, image_url text, headline text, body text, cta_label text,
  destination_url text, starts_at timestamptz, ends_at timestamptz,
  pushed_at timestamptz, activation text
)
language sql stable security definer set search_path = public as $$
  select c.id, c.image_url, c.headline, c.body, c.cta_label, c.destination_url,
         c.starts_at, c.ends_at, c.pushed_at, c.activation
  from public.promo_campaigns c
  where c.archived_at is null
    and (c.activation = 'pushed'
         or (c.activation = 'scheduled' and c.starts_at <= now()))
    and (c.ends_at is null or c.ends_at > now())
    and public.promo_campaign_destination_ok(c.destination_url)
    and public.promo_ad_image_ok(c.image_url)
  limit 20
$$;
revoke all on function public.live_promo_campaigns() from public;
grant execute on function public.live_promo_campaigns() to anon, authenticated;

-- Make sure the content-free signal table is in the Realtime publication.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public'
         and tablename = 'promo_campaign_signals')
  then
    alter publication supabase_realtime add table public.promo_campaign_signals;
  end if;
end $$;

-- Down: restore the Uber-only rule from 20261001000000_promo_campaigns.sql.
