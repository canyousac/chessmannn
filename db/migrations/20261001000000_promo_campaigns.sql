-- Migration: full-page sponsored campaigns (a separate format from the
-- floating promo_ads cards, which this file does not touch).
--
-- Activation contract (see src/lib/ads/campaigns.ts):
--   activation = 'draft'     saved, never delivered
--   activation = 'scheduled' delivered while starts_at <= now() < ends_at
--   activation = 'pushed'    delivered immediately (pushed_at) until ends_at
--                            (when set) or an explicit stop; starts_at kept
--   activation = 'stopped'   never delivered until pushed/scheduled again
--   archived_at not null     never delivered, hidden from the active list
--
-- Security: anon/authenticated get NO table grant. Public pages read display
-- fields only through public.live_promo_campaigns() (SECURITY DEFINER), and
-- learn about changes through promo_campaign_signals, whose rows carry only a
-- bigint id and a timestamp. Writes are global admins only
-- (public.has_role(uid,'admin')), same as promo_ads. Safe to re-run.

create table if not exists public.promo_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  advertiser text not null default 'uber',
  image_url text not null,
  headline text not null,
  body text,
  cta_label text not null default 'Learn more',
  destination_url text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  activation text not null default 'draft',
  pushed_at timestamptz,
  stopped_at timestamptz,
  archived_at timestamptz,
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
      ('promo_campaigns_name_len',      'check (char_length(name) between 1 and 120)'),
      ('promo_campaigns_headline_len',  'check (char_length(headline) between 1 and 90)'),
      ('promo_campaigns_body_len',      'check (body is null or char_length(body) <= 280)'),
      ('promo_campaigns_cta_len',       'check (char_length(cta_label) between 1 and 30)'),
      ('promo_campaigns_image_ok',      'check (public.promo_ad_image_ok(image_url))'),
      ('promo_campaigns_destination_ok','check (public.promo_ad_destination_ok(destination_url) and destination_url ~* ''^https://'')'),
      ('promo_campaigns_activation',    'check (activation in (''draft'',''scheduled'',''pushed'',''stopped''))'),
      ('promo_campaigns_schedule_order','check (ends_at is null or starts_at is null or ends_at > starts_at)'),
      ('promo_campaigns_scheduled_start','check (activation <> ''scheduled'' or starts_at is not null)'),
      ('promo_campaigns_pushed_at',     'check (activation <> ''pushed'' or pushed_at is not null)')
    ) as v(name, def)
  loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = 'public.promo_campaigns'::regclass and conname = c.name
    ) then
      execute format('alter table public.promo_campaigns add constraint %I %s', c.name, c.def);
    end if;
  end loop;
end $$;

create or replace function public.promo_campaigns_stamp()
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

drop trigger if exists promo_campaigns_stamp on public.promo_campaigns;
create trigger promo_campaigns_stamp before insert or update on public.promo_campaigns
  for each row execute function public.promo_campaigns_stamp();

revoke all on public.promo_campaigns from anon, authenticated;
grant select, insert, update, delete on public.promo_campaigns to authenticated;
grant all on public.promo_campaigns to service_role;
alter table public.promo_campaigns enable row level security;

drop policy if exists "promo_campaigns_admin_select" on public.promo_campaigns;
drop policy if exists "promo_campaigns_admin_insert" on public.promo_campaigns;
drop policy if exists "promo_campaigns_admin_update" on public.promo_campaigns;
drop policy if exists "promo_campaigns_admin_delete" on public.promo_campaigns;
create policy "promo_campaigns_admin_select" on public.promo_campaigns for select to authenticated
  using (public.has_role(auth.uid(), 'admin'));
create policy "promo_campaigns_admin_insert" on public.promo_campaigns for insert to authenticated
  with check (public.has_role(auth.uid(), 'admin'));
create policy "promo_campaigns_admin_update" on public.promo_campaigns for update to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));
create policy "promo_campaigns_admin_delete" on public.promo_campaigns for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'));

-- Public read: display fields of currently deliverable campaigns, plus the
-- next schedule boundary so open pages can re-check exactly when it passes.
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
    and public.promo_ad_destination_ok(c.destination_url)
    and c.destination_url ~* '^https://'
    and public.promo_ad_image_ok(c.image_url)
  limit 20
$$;

create or replace function public.next_promo_campaign_boundary()
returns timestamptz
language sql stable security definer set search_path = public as $$
  select min(t) from (
    select starts_at as t from public.promo_campaigns
     where archived_at is null and activation = 'scheduled' and starts_at > now()
    union all
    select ends_at from public.promo_campaigns
     where archived_at is null and activation in ('scheduled','pushed') and ends_at > now()
  ) b
$$;

revoke all on function public.live_promo_campaigns() from public;
revoke all on function public.next_promo_campaign_boundary() from public;
grant execute on function public.live_promo_campaigns() to anon, authenticated;
grant execute on function public.next_promo_campaign_boundary() to anon, authenticated;

-- Change signals for Realtime: no campaign data, only "something changed".
create table if not exists public.promo_campaign_signals (
  id bigint generated always as identity primary key,
  changed_at timestamptz not null default now()
);
revoke all on public.promo_campaign_signals from anon, authenticated;
grant select on public.promo_campaign_signals to anon, authenticated;
grant all on public.promo_campaign_signals to service_role;
alter table public.promo_campaign_signals enable row level security;
drop policy if exists "promo_campaign_signals_read" on public.promo_campaign_signals;
create policy "promo_campaign_signals_read" on public.promo_campaign_signals
  for select to anon, authenticated using (true);

create or replace function public.promo_campaigns_signal()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.promo_campaign_signals where changed_at < now() - interval '1 day';
  insert into public.promo_campaign_signals default values;
  return null;
end $$;
revoke all on function public.promo_campaigns_signal() from public;

drop trigger if exists promo_campaigns_signal on public.promo_campaigns;
create trigger promo_campaigns_signal after insert or update or delete on public.promo_campaigns
  for each statement execute function public.promo_campaigns_signal();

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

-- Down:
-- alter publication supabase_realtime drop table public.promo_campaign_signals;
-- drop table if exists public.promo_campaign_signals;
-- drop table if exists public.promo_campaigns;
-- drop function if exists public.live_promo_campaigns();
-- drop function if exists public.next_promo_campaign_boundary();
-- drop function if exists public.promo_campaigns_signal();
-- drop function if exists public.promo_campaigns_stamp();
