-- Migration (REVIEW BEFORE APPLYING): admin-managed destination domains for
-- floating sponsored cards (public.promo_ads). Replaces the hardcoded
-- uber.com/ubereats.com rule with a table global admins manage. Uber domains
-- are seeded so existing cards keep working. promo_campaigns is untouched.
-- Mirrors destinationProblem/normalizeDomain in src/lib/ads/ads.ts.
-- Rollback: db/rollbacks/20261109000000_promo_ad_approved_domains_down.sql

create table if not exists public.promo_ad_approved_domains (
  domain text primary key
    check (char_length(domain) <= 253
       and domain = lower(domain)
       and domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,59})$'),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

insert into public.promo_ad_approved_domains (domain) values ('uber.com'), ('ubereats.com')
on conflict (domain) do nothing;

alter table public.promo_ad_approved_domains enable row level security;
revoke all on public.promo_ad_approved_domains from anon;
grant select, insert, delete on public.promo_ad_approved_domains to authenticated;
grant all on public.promo_ad_approved_domains to service_role;

drop policy if exists "promo_ad_domains_admin_select" on public.promo_ad_approved_domains;
drop policy if exists "promo_ad_domains_admin_insert" on public.promo_ad_approved_domains;
drop policy if exists "promo_ad_domains_admin_delete" on public.promo_ad_approved_domains;
create policy "promo_ad_domains_admin_select" on public.promo_ad_approved_domains for select to authenticated
  using (public.has_role(auth.uid(), 'admin'));
create policy "promo_ad_domains_admin_insert" on public.promo_ad_approved_domains for insert to authenticated
  with check (public.has_role(auth.uid(), 'admin'));
create policy "promo_ad_domains_admin_delete" on public.promo_ad_approved_domains for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'));

-- Well-formed http(s) URL with a DNS hostname: no userinfo, no IP literal,
-- no whitespace/backslash. Returns the lowercased host, or null.
create or replace function public.promo_ad_destination_host(_url text)
returns text language sql immutable strict set search_path = pg_catalog as $$
  select case
    when char_length(_url) <= 2048
     and _url !~ '[[:space:]\\]'
     and _url ~* '^https?://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,59})\.?(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
    then rtrim(lower(substring(_url from '^[A-Za-z]+://([^/?#:]+)')), '.')
  end
$$;

-- Exact domain or dot-boundary subdomain of an approved domain.
create or replace function public.promo_ad_destination_approved(_url text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select exists (
      select 1 from public.promo_ad_approved_domains d
      where h = d.domain or right(h, char_length(d.domain) + 1) = '.' || d.domain)
    from (select public.promo_ad_destination_host(_url) as h) x
    where h is not null), false)
$$;
revoke all on function public.promo_ad_destination_approved(text) from public;
grant execute on function public.promo_ad_destination_approved(text) to anon, authenticated;

-- Public-safe list for spectator-side eligibility (domains are not secret).
create or replace function public.promo_ad_approved_domain_list()
returns setof text language sql stable security definer set search_path = public as $$
  select domain from public.promo_ad_approved_domains order by domain
$$;
revoke all on function public.promo_ad_approved_domain_list() from public;
grant execute on function public.promo_ad_approved_domain_list() to anon, authenticated;

-- A CHECK constraint cannot read a table, so writes are validated by trigger.
alter table public.promo_ads drop constraint if exists promo_ads_destination_ok;

create or replace function public.promo_ads_destination_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if public.promo_ad_destination_host(new.destination_url) is null then
    raise exception 'Destination is not a valid http(s) link' using errcode = '23514', hint = 'invalid';
  end if;
  if not public.promo_ad_destination_approved(new.destination_url) then
    raise exception 'This destination domain is not approved yet' using errcode = '23514', hint = 'unapproved';
  end if;
  return new;
end $$;

drop trigger if exists promo_ads_destination_guard on public.promo_ads;
create trigger promo_ads_destination_guard
  before insert or update of destination_url on public.promo_ads
  for each row execute function public.promo_ads_destination_guard();

-- Spectator read: same rules as before, allowlist now from the table, so
-- removing a domain stops its cards immediately.
drop policy if exists "promo_ads_public_eligible" on public.promo_ads;
create policy "promo_ads_public_eligible" on public.promo_ads for select to anon, authenticated
  using (
    is_active
    and cardinality(slots) > 0
    and public.promo_ad_slots_ok(slots)
    and public.promo_ad_destination_approved(destination_url)
    and public.promo_ad_image_ok(image_url)
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now())
  );
