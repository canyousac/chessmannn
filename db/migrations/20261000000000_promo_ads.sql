-- Migration: promo ads (sponsored cards on public spectator pages)
--
-- Static image-and-link cards only: predefined slots, approved http(s)
-- destinations (uber.com / ubereats.com and their subdomains), no advertiser
-- HTML or scripts. Safe to run more than once: every object is created with
-- IF NOT EXISTS / OR REPLACE, constraints are added only when missing, and
-- every policy this file owns is dropped by its exact name and recreated.
-- No policy owned by another migration is touched.
--
-- Management is limited to GLOBAL administrators: public.has_role(uid,'admin')
-- over public.user_roles (migration 20260729000200). Academy/organization
-- admins (is_org_member) are deliberately NOT granted access.

-- 0. Preconditions: fail fast instead of creating policies that never match.
do $$
begin
  if to_regprocedure('public.has_role(uuid, public.app_role)') is null then
    raise exception 'promo_ads: public.has_role(uuid, app_role) is missing';
  end if;
  if not exists (
    select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
    where t.typname = 'app_role' and t.typnamespace = 'public'::regnamespace
      and e.enumlabel = 'admin'
  ) then
    raise exception 'promo_ads: app_role has no ''admin'' value';
  end if;
end $$;

-- 1. Validation helpers (immutable, used by constraints and the read policy).

-- Approved destination: http(s), host is uber.com / ubereats.com or a
-- subdomain of them, optional port, then path/query/fragment or end.
-- Rejects userinfo (user@host), lookalikes (uber.com.example.org,
-- notuber.com), other schemes, whitespace and backslashes.
-- Keep in sync with APPROVED_AD_HOSTS in src/lib/ads/ads.ts.
create or replace function public.promo_ad_destination_ok(_url text)
returns boolean language sql immutable strict set search_path = pg_catalog as $$
  select char_length(_url) <= 2048
     and _url !~ '[[:space:]\\]'
     and _url ~* '^https?://([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)*(uber|ubereats)\.com(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
$$;

create or replace function public.promo_ad_image_ok(_url text)
returns boolean language sql immutable strict set search_path = pg_catalog as $$
  select char_length(_url) <= 2048
     and _url !~ '[[:space:]\\]'
     and _url ~* '^https://[a-z0-9.-]+(:[0-9]{1,5})?/[^[:space:]]*$'
$$;

create or replace function public.promo_ad_slots_ok(_slots text[])
returns boolean language sql immutable strict set search_path = pg_catalog as $$
  select array_position(_slots, null) is null
     and _slots <@ array[
       'PUBLIC_TOURNAMENT_TOP',
       'PUBLIC_TOURNAMENT_BOTTOM',
       'PUBLIC_PLAYER_TOP',
       'PUBLIC_STANDINGS_TOP',
       'PUBLIC_STANDINGS_MIDDLE'
     ]::text[]
$$;

-- 2. Table (bare shape; constraints below so reruns converge).
create table if not exists public.promo_ads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  advertiser text not null default 'uber',
  image_url text not null,
  headline text,
  cta_label text not null default 'Learn more',
  destination_url text not null,
  is_active boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  slots text[] not null default '{}',
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('promo_ads_name_len',        'check (char_length(name) between 1 and 120)'),
      ('promo_ads_advertiser_len',  'check (char_length(advertiser) between 1 and 60)'),
      ('promo_ads_headline_len',    'check (headline is null or char_length(headline) <= 90)'),
      ('promo_ads_cta_len',         'check (char_length(cta_label) between 1 and 30)'),
      ('promo_ads_image_ok',        'check (public.promo_ad_image_ok(image_url))'),
      ('promo_ads_destination_ok',  'check (public.promo_ad_destination_ok(destination_url))'),
      ('promo_ads_slots_ok',        'check (public.promo_ad_slots_ok(slots))'),
      ('promo_ads_schedule_order',  'check (ends_at is null or starts_at is null or ends_at > starts_at)')
    ) as v(name, def)
  loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = 'public.promo_ads'::regclass and conname = c.name
    ) then
      execute format('alter table public.promo_ads add constraint %I %s', c.name, c.def);
    end if;
  end loop;
end $$;

create index if not exists promo_ads_slots_idx on public.promo_ads using gin (slots);

-- 3. Server-owned columns: creator is the caller, timestamps are server time.
create or replace function public.promo_ads_stamp()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists promo_ads_stamp on public.promo_ads;
create trigger promo_ads_stamp before insert or update on public.promo_ads
  for each row execute function public.promo_ads_stamp();

-- 4. Grants: anon reads only; writes are authenticated + RLS(admin).
revoke all on public.promo_ads from anon;
grant select on public.promo_ads to anon;
grant select, insert, update, delete on public.promo_ads to authenticated;
grant all on public.promo_ads to service_role;

alter table public.promo_ads enable row level security;

-- 5. Table policies (owned by this file; dropped by name and recreated).
drop policy if exists "promo_ads_public_eligible" on public.promo_ads;
drop policy if exists "promo_ads_admin_select" on public.promo_ads;
drop policy if exists "promo_ads_admin_insert" on public.promo_ads;
drop policy if exists "promo_ads_admin_update" on public.promo_ads;
drop policy if exists "promo_ads_admin_delete" on public.promo_ads;

-- Spectators (and signed-in non-admins) see only eligible ads.
create policy "promo_ads_public_eligible" on public.promo_ads for select to anon, authenticated
  using (
    is_active
    and cardinality(slots) > 0
    and public.promo_ad_slots_ok(slots)
    and public.promo_ad_destination_ok(destination_url)
    and public.promo_ad_image_ok(image_url)
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now())
  );

create policy "promo_ads_admin_select" on public.promo_ads for select to authenticated
  using (public.has_role(auth.uid(), 'admin'));
create policy "promo_ads_admin_insert" on public.promo_ads for insert to authenticated
  with check (public.has_role(auth.uid(), 'admin'));
create policy "promo_ads_admin_update" on public.promo_ads for update to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));
create policy "promo_ads_admin_delete" on public.promo_ads for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'));

-- 6. Creative storage. Public bucket: images are served from
-- /storage/v1/object/public/promo-ads/... without any SELECT policy, so no
-- anon SELECT policy is created (that would only allow listing the bucket).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('promo-ads', 'promo-ads', true, 2097152,
        array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "promo_ads_bucket_read" on storage.objects;
drop policy if exists "promo_ads_bucket_admin_select" on storage.objects;
drop policy if exists "promo_ads_bucket_insert" on storage.objects;
drop policy if exists "promo_ads_bucket_update" on storage.objects;
drop policy if exists "promo_ads_bucket_delete" on storage.objects;

create policy "promo_ads_bucket_admin_select" on storage.objects for select to authenticated
  using (bucket_id = 'promo-ads' and public.has_role(auth.uid(), 'admin'));
create policy "promo_ads_bucket_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'promo-ads' and public.has_role(auth.uid(), 'admin'));
create policy "promo_ads_bucket_update" on storage.objects for update to authenticated
  using (bucket_id = 'promo-ads' and public.has_role(auth.uid(), 'admin'))
  with check (bucket_id = 'promo-ads' and public.has_role(auth.uid(), 'admin'));
create policy "promo_ads_bucket_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'promo-ads' and public.has_role(auth.uid(), 'admin'));

-- Down:
-- drop policy if exists "promo_ads_bucket_admin_select" on storage.objects;
-- drop policy if exists "promo_ads_bucket_insert" on storage.objects;
-- drop policy if exists "promo_ads_bucket_update" on storage.objects;
-- drop policy if exists "promo_ads_bucket_delete" on storage.objects;
-- drop table if exists public.promo_ads;
-- drop function if exists public.promo_ads_stamp();
-- drop function if exists public.promo_ad_destination_ok(text);
-- drop function if exists public.promo_ad_image_ok(text);
-- drop function if exists public.promo_ad_slots_ok(text[]);
-- delete from storage.buckets where id = 'promo-ads';  -- only once the bucket is empty
