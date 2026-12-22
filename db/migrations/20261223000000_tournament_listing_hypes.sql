-- Join the Hype — public tournament and event engagement.
-- Prepared for review only; this file is intentionally NOT applied by v0.
-- Apply manually to the Supabase project (SQL editor or `supabase db push`).
--
-- Adds:
-- 1. public.tournament_listing_hypes — one active hype per authenticated user
--    per public listing (event or tournament), enforced by a unique key.
-- 2. Listing hype RPCs:
--      public.listing_hype_states(text, uuid[])   aggregate counts + viewer state
--      public.add_listing_hype(text, uuid)        validated, rate-limited write
--      public.remove_listing_hype(text, uuid)     remove the caller's own hype
-- 3. public_homepage_discovery gains hype_count, viewer_hyped and `_sort`
--    ('default' | 'hyped'). The default ordering is unchanged; 'hyped' orders
--    by hype_count desc, then start_date asc nulls last, then name asc.

begin;

create table if not exists public.tournament_listing_hypes (
  id uuid primary key default gen_random_uuid(),
  listing_type text not null check (listing_type in ('event', 'tournament')),
  listing_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint tournament_listing_hypes_one_per_user
    unique (listing_type, listing_id, user_id)
);

create index if not exists tournament_listing_hypes_listing_idx
  on public.tournament_listing_hypes (listing_type, listing_id);
create index if not exists tournament_listing_hypes_user_recent_idx
  on public.tournament_listing_hypes (user_id, created_at desc);

alter table public.tournament_listing_hypes enable row level security;

-- Counts are exposed only through the SECURITY DEFINER RPCs below. Anonymous
-- visitors get no table access; signed-in users may read only their own rows.
revoke all on table public.tournament_listing_hypes from public, anon, authenticated;
grant select on table public.tournament_listing_hypes to authenticated;
grant all on table public.tournament_listing_hypes to service_role;

create policy tournament_listing_hypes_select_own
  on public.tournament_listing_hypes
  for select to authenticated
  using (user_id = auth.uid());

-- A listing is hype-eligible only while it is publicly discoverable: events in
-- published/running, public tournaments in registration/running. Drafts,
-- archived and finished listings can never receive new hypes.
create or replace function public.listing_hype_target_is_public(
  _listing_type text,
  _listing_id uuid
) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case _listing_type
    when 'event' then exists (
      select 1
        from public.events e
       where e.id = _listing_id
         and e.status::text in ('published', 'running')
    )
    when 'tournament' then exists (
      select 1
        from public.tournaments t
       where t.id = _listing_id
         and t.is_public
         and t.status::text in ('registration', 'running')
    )
    else false
  end;
$$;

revoke all on function public.listing_hype_target_is_public(text, uuid) from public, anon, authenticated;
grant execute on function public.listing_hype_target_is_public(text, uuid) to service_role;

-- Batch read: aggregate counts plus the caller's own hype state. Safe for
-- anonymous callers (auth.uid() is null, viewer_hyped is always false).
create or replace function public.listing_hype_states(
  _listing_type text,
  _listing_ids uuid[]
) returns table (
  listing_id uuid,
  hype_count bigint,
  viewer_hyped boolean,
  eligible boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if _listing_type is null or _listing_type not in ('event', 'tournament') then
    raise exception 'invalid_listing_type' using errcode = '22023';
  end if;
  if coalesce(array_length(_listing_ids, 1), 0) > 60 then
    raise exception 'too_many_listings' using errcode = '22023';
  end if;

  return query
  with requested as (
    select distinct unnest(coalesce(_listing_ids, array[]::uuid[])) as listing_id
  ),
  totals as (
    select h.listing_id, count(*)::bigint as hype_count
      from public.tournament_listing_hypes h
     where h.listing_type = _listing_type
       and h.listing_id in (select r.listing_id from requested r)
     group by h.listing_id
  ),
  mine as (
    select h.listing_id
      from public.tournament_listing_hypes h
     where auth.uid() is not null
       and h.user_id = auth.uid()
       and h.listing_type = _listing_type
       and h.listing_id in (select r.listing_id from requested r)
  )
  select r.listing_id,
         coalesce(t.hype_count, 0)::bigint as hype_count,
         exists(select 1 from mine m where m.listing_id = r.listing_id) as viewer_hyped,
         public.listing_hype_target_is_public(_listing_type, r.listing_id) as eligible
    from requested r
    left join totals t on t.listing_id = r.listing_id;
end;
$$;

revoke all on function public.listing_hype_states(text, uuid[]) from public;
grant execute on function public.listing_hype_states(text, uuid[]) to anon, authenticated;

-- Idempotent add: the unique constraint makes duplicate requests harmless and
-- concurrent submits cannot create a second active hype for the same user.
create or replace function public.add_listing_hype(
  _listing_type text,
  _listing_id uuid
) returns table (
  hype_count bigint,
  viewer_hyped boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _recent integer;
  _count bigint;
begin
  if _uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if _listing_type is null or _listing_type not in ('event', 'tournament') or _listing_id is null then
    raise exception 'invalid_listing' using errcode = '22023';
  end if;
  if not public.listing_hype_target_is_public(_listing_type, _listing_id) then
    raise exception 'listing_not_eligible' using errcode = 'P0001';
  end if;

  -- Burst protection: one account cannot fan out hypes faster than this.
  select count(*) into _recent
    from public.tournament_listing_hypes h
   where h.user_id = _uid
     and h.created_at > now() - interval '1 minute';
  if _recent >= 20 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  insert into public.tournament_listing_hypes (listing_type, listing_id, user_id)
  values (_listing_type, _listing_id, _uid)
  on conflict on constraint tournament_listing_hypes_one_per_user do nothing;

  select count(*)::bigint into _count
    from public.tournament_listing_hypes h
   where h.listing_type = _listing_type
     and h.listing_id = _listing_id;

  return query select _count, true;
end;
$$;

revoke all on function public.add_listing_hype(text, uuid) from public, anon;
grant execute on function public.add_listing_hype(text, uuid) to authenticated;

-- Remove: always scoped to the caller's own row; another user's hype cannot be
-- removed. Removal stays available even after registration/lifecycle closes.
create or replace function public.remove_listing_hype(
  _listing_type text,
  _listing_id uuid
) returns table (
  hype_count bigint,
  viewer_hyped boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _count bigint;
begin
  if _uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if _listing_type is null or _listing_type not in ('event', 'tournament') or _listing_id is null then
    raise exception 'invalid_listing' using errcode = '22023';
  end if;

  delete from public.tournament_listing_hypes h
   where h.listing_type = _listing_type
     and h.listing_id = _listing_id
     and h.user_id = _uid;

  select count(*)::bigint into _count
    from public.tournament_listing_hypes h
   where h.listing_type = _listing_type
     and h.listing_id = _listing_id;

  return query select _count, false;
end;
$$;

revoke all on function public.remove_listing_hype(text, uuid) from public, anon;
grant execute on function public.remove_listing_hype(text, uuid) to authenticated;

-- Discovery now carries hype counts and the viewer's own hype state, and can
-- rank by hype. Default ordering stays exactly as it was.
drop function if exists public.public_homepage_discovery(text, text, text, text, date, date, integer, integer);

create or replace function public.public_homepage_discovery(
  _search text default null, _location text default null, _status text default 'all',
  _format text default null, _date_from date default null, _date_to date default null,
  _limit integer default 12, _offset integer default 0, _sort text default 'default'
) returns table(
  submission_id uuid, target_type text, tournament_id uuid, event_id uuid,
  name text, slug text, pairing_system text, num_rounds integer, target_status text,
  start_date date, end_date date, venue text, city text, academy_name text,
  academy_logo text, registration_available boolean, section_count integer,
  sections jsonb, banner_url text, hype_count bigint, viewer_hyped boolean, total_count bigint
) language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(char_length(_search),0) > 120 or coalesce(char_length(_location),0) > 120 then
    raise exception 'search_filter_too_long' using errcode = '22023';
  end if;
  if _status not in ('all','live','upcoming') then raise exception 'invalid_discovery_status' using errcode = '22023'; end if;
  if _date_from is not null and _date_to is not null and _date_to < _date_from then raise exception 'invalid_date_range' using errcode = '22023'; end if;
  if coalesce(_sort, 'default') not in ('default','hyped') then raise exception 'invalid_discovery_sort' using errcode = '22023'; end if;
  perform public.homepage_listing_expire_rows();
  perform public.event_homepage_expire_rows();
  return query
  with candidates as (
    select s.id as submission_id, 'tournament'::text as target_type, t.id as tournament_id,
      null::uuid as event_id, t.name, t.slug, t.pairing_system::text as pairing_system,
      t.num_rounds, t.status::text as target_status, t.start_date, t.end_date, t.venue,
      coalesce(ev.city, '') as city, o.name as academy_name, o.logo_url as academy_logo,
      exists(select 1 from public.registration_forms rf where rf.tournament_id = t.id and rf.status::text = 'published') as registration_available,
      0::integer as section_count, '[]'::jsonb as sections, null::text as banner_url
    from public.tournament_homepage_submissions s
    join public.tournaments t on t.id = s.tournament_id
    join public.organizations o on o.id = t.organization_id
    left join public.events ev on ev.id = t.event_id
    where s.status = 'approved'
      and s.publication_state in ('published','scheduled')
      and (s.display_from is null or s.display_from <= now())
      and (s.display_until is null or now() < s.display_until)
      and t.is_public
      and t.status::text in ('registration','running')
      and (_search is null or t.name ilike '%' || _search || '%' or o.name ilike '%' || _search || '%')
      and (_location is null or coalesce(ev.city, t.venue, '') ilike '%' || _location || '%')
      and (_format is null or t.pairing_system::text = _format)
      -- Child tournaments of a published event are shown by that event card,
      -- unless the child has its own separately published listing.
      and not exists (
        select 1 from public.event_homepage_submissions es
         where t.event_id is not null and es.event_id = t.event_id and es.status = 'approved'
           and es.publication_state in ('published','scheduled')
           and (es.display_from is null or es.display_from <= now())
           and (es.display_until is null or now() < es.display_until)
      )
      and (_date_from is null or t.start_date >= _date_from)
      and (_date_to is null or t.start_date <= _date_to)
      and (_status = 'all'
        or (_status = 'live' and t.status::text = 'running')
        or (_status = 'upcoming' and t.status::text = 'registration' and t.start_date >= current_date))
    union all
    select s.id, 'event'::text, null::uuid, e.id, e.name, e.slug, null::text, null::integer,
      e.status::text, e.start_date, e.end_date, e.venue, coalesce(e.city, ''), o.name, o.logo_url,
      exists(select 1 from public.registration_forms rf where rf.event_id = e.id and rf.status::text = 'published'),
      (select count(*)::integer from public.tournaments t where t.event_id = e.id),
      coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'category', t.pairing_system::text) order by t.name)
        from public.tournaments t where t.event_id = e.id), '[]'::jsonb),
      coalesce(
        form_branding.registration_branding -> 'hero' ->> 'desktop',
        form_branding.registration_branding -> 'hero' ->> 'tablet',
        form_branding.registration_branding -> 'hero' ->> 'mobile',
        e.registration_branding -> 'hero' ->> 'desktop',
        e.registration_branding -> 'hero' ->> 'tablet',
        e.registration_branding -> 'hero' ->> 'mobile'
      )
    from public.event_homepage_submissions s
    join public.events e on e.id = s.event_id
    join public.organizations o on o.id = e.organization_id
    left join lateral (
      select rf.registration_branding from public.registration_forms rf
       where rf.event_id = e.id and rf.status::text = 'published'
       order by rf.updated_at desc limit 1
    ) form_branding on true
    where s.status = 'approved'
      and s.publication_state in ('published','scheduled')
      and (s.display_from is null or s.display_from <= now())
      and (s.display_until is null or now() < s.display_until)
      and e.status::text in ('published','running')
      and (_search is null or e.name ilike '%' || _search || '%' or o.name ilike '%' || _search || '%')
      and (_location is null or concat_ws(' ', e.city, e.venue) ilike '%' || _location || '%')
      and (_date_from is null or e.start_date >= _date_from)
      and (_date_to is null or e.start_date <= _date_to)
      and (_status = 'all'
        or (_status = 'upcoming' and e.status::text = 'published' and e.start_date >= current_date)
        or (_status = 'live' and e.status::text = 'running'))
  ),
  hype_totals as (
    select h.listing_type, h.listing_id, count(*)::bigint as hype_count
      from public.tournament_listing_hypes h
     group by h.listing_type, h.listing_id
  ),
  viewer_hypes as (
    select h.listing_type, h.listing_id
      from public.tournament_listing_hypes h
     where auth.uid() is not null and h.user_id = auth.uid()
  ),
  enriched as (
    select c.*,
      coalesce(ht.hype_count, 0)::bigint as hype_count,
      (vh.listing_id is not null) as viewer_hyped
    from candidates c
    left join hype_totals ht
      on ht.listing_type = c.target_type
     and ht.listing_id = case when c.target_type = 'event' then c.event_id else c.tournament_id end
    left join viewer_hypes vh
      on vh.listing_type = c.target_type
     and vh.listing_id = case when c.target_type = 'event' then c.event_id else c.tournament_id end
  )
  select e.submission_id, e.target_type, e.tournament_id, e.event_id,
    e.name, e.slug, e.pairing_system, e.num_rounds, e.target_status,
    e.start_date, e.end_date, e.venue, e.city, e.academy_name,
    e.academy_logo, e.registration_available, e.section_count,
    e.sections, e.banner_url, e.hype_count, e.viewer_hyped, count(*) over()
  from enriched e
  order by
    case when _sort = 'hyped' then 0
         when e.target_status = 'running' then 0 else 1 end,
    case when _sort = 'hyped' then e.hype_count end desc,
    e.start_date asc nulls last, e.name asc
  limit greatest(1, least(coalesce(_limit,12),40)) offset greatest(coalesce(_offset,0),0);
end;
$$;

revoke all on function public.public_homepage_discovery(text, text, text, text, date, date, integer, integer, text) from public;
grant execute on function public.public_homepage_discovery(text, text, text, text, date, date, integer, integer, text) to anon, authenticated;

commit;
