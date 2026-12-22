-- Anonymous "Join the Hype" — guest hypes for public listings.
-- Prepared for review only; this file is intentionally NOT applied by v0.
-- Apply manually to the Supabase project (SQL editor or `supabase db push`).
-- Requires 20261223000000_tournament_listing_hypes.sql to be applied first.
--
-- Adds:
-- 1. public.listing_guest_hypes — one guest hype per server-issued anonymous
--    visitor key per public listing, enforced by a unique key. The table is
--    service-role only: browsers never read or write it directly.
-- 2. public.add_listing_guest_hype(text, uuid, text, text) — validated,
--    duplicate-safe and rate-limited write, executable only by service_role.
-- 3. public.listing_guest_hype_viewer(text, uuid[], uuid[]) — batch viewer
--    state for the anonymous visitor, executable only by service_role.
-- 4. Updates listing_hype_states and public_homepage_discovery so counts are
--    the sum of authenticated and guest hypes. Viewer state for guests is
--    merged server-side through the service-role RPC above.

begin;

create table if not exists public.listing_guest_hypes (
  id uuid primary key default gen_random_uuid(),
  listing_type text not null check (listing_type in ('event', 'tournament')),
  listing_id uuid not null,
  visitor_key text not null check (visitor_key ~ '^[0-9a-f]{64}$'),
  ip_key text check (ip_key is null or ip_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  constraint listing_guest_hypes_one_per_visitor
    unique (listing_type, listing_id, visitor_key)
);

create index if not exists listing_guest_hypes_listing_idx
  on public.listing_guest_hypes (listing_type, listing_id);
create index if not exists listing_guest_hypes_visitor_recent_idx
  on public.listing_guest_hypes (visitor_key, created_at desc);
create index if not exists listing_guest_hypes_ip_recent_idx
  on public.listing_guest_hypes (ip_key, created_at desc)
  where ip_key is not null;

alter table public.listing_guest_hypes enable row level security;

-- Counts and viewer state are exposed only through the SECURITY DEFINER RPCs.
-- Anonymous and authenticated roles get no table access at all.
revoke all on table public.listing_guest_hypes from public, anon, authenticated;
grant all on table public.listing_guest_hypes to service_role;

-- Guest write: idempotent per visitor, validates public eligibility, and
-- throttles each visitor key plus the hashed request IP. Only the server's
-- service-role client can execute it, so a browser cannot forge a visitor key
-- to bypass the server-issued cookie or its rate limits.
create or replace function public.add_listing_guest_hype(
  _listing_type text,
  _listing_id uuid,
  _visitor_key text,
  _ip_key text default null
) returns table (
  hype_count bigint,
  viewer_hyped boolean,
  already_hyped boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  _already boolean := false;
  _count bigint;
  _visitor_recent integer;
  _ip_recent integer;
begin
  if _visitor_key is null or _visitor_key !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_visitor' using errcode = '22023';
  end if;
  if _ip_key is not null and _ip_key !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_visitor' using errcode = '22023';
  end if;
  if _listing_type is null or _listing_type not in ('event', 'tournament') or _listing_id is null then
    raise exception 'invalid_listing' using errcode = '22023';
  end if;
  if not public.listing_hype_target_is_public(_listing_type, _listing_id) then
    raise exception 'listing_not_eligible' using errcode = 'P0001';
  end if;

  -- Serialize writes for one visitor (and one IP) so concurrent requests
  -- cannot slip past the duplicate check or the burst counters.
  perform pg_advisory_xact_lock(hashtextextended('guest_hype_visitor:' || _visitor_key, 0));
  if _ip_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('guest_hype_ip:' || _ip_key, 0));
  end if;

  select exists (
    select 1
      from public.listing_guest_hypes h
     where h.listing_type = _listing_type
       and h.listing_id = _listing_id
       and h.visitor_key = _visitor_key
  ) into _already;

  if not _already then
    -- One visitor cannot fan out hypes faster than this.
    select count(*) into _visitor_recent
      from public.listing_guest_hypes h
     where h.visitor_key = _visitor_key
       and h.created_at > now() - interval '10 minutes';
    if _visitor_recent >= 12 then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;

    -- Cleared cookies from one network still hit this cap.
    if _ip_key is not null then
      select count(*) into _ip_recent
        from public.listing_guest_hypes h
       where h.ip_key = _ip_key
         and h.created_at > now() - interval '10 minutes';
      if _ip_recent >= 60 then
        raise exception 'rate_limited' using errcode = 'P0001';
      end if;
    end if;

    insert into public.listing_guest_hypes (listing_type, listing_id, visitor_key, ip_key)
    values (_listing_type, _listing_id, _visitor_key, _ip_key)
    on conflict on constraint listing_guest_hypes_one_per_visitor do nothing;
  end if;

  select
    (select count(*)
       from public.tournament_listing_hypes uh
      where uh.listing_type = _listing_type
        and uh.listing_id = _listing_id)
    + (select count(*)
         from public.listing_guest_hypes gh
        where gh.listing_type = _listing_type
          and gh.listing_id = _listing_id)
  into _count;

  return query select _count, true, _already;
end;
$$;

revoke all on function public.add_listing_guest_hype(text, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.add_listing_guest_hype(text, uuid, text, text)
  to service_role;

-- Batch viewer state for one anonymous visitor. Only returns which of the
-- requested public listings this visitor has hyped; never exposes other rows.
create or replace function public.listing_guest_hype_viewer(
  _visitor_key text,
  _event_ids uuid[] default array[]::uuid[],
  _tournament_ids uuid[] default array[]::uuid[]
) returns table (
  listing_type text,
  listing_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if _visitor_key is null or _visitor_key !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_visitor' using errcode = '22023';
  end if;
  if coalesce(array_length(_event_ids, 1), 0) > 60
     or coalesce(array_length(_tournament_ids, 1), 0) > 60 then
    raise exception 'too_many_listings' using errcode = '22023';
  end if;

  return query
    select distinct h.listing_type, h.listing_id
      from public.listing_guest_hypes h
     where h.visitor_key = _visitor_key
       and (
         (h.listing_type = 'event'
           and h.listing_id = any(coalesce(_event_ids, array[]::uuid[])))
         or (h.listing_type = 'tournament'
           and h.listing_id = any(coalesce(_tournament_ids, array[]::uuid[])))
       );
end;
$$;

revoke all on function public.listing_guest_hype_viewer(text, uuid[], uuid[])
  from public, anon, authenticated;
grant execute on function public.listing_guest_hype_viewer(text, uuid[], uuid[])
  to service_role;

-- Batch read: aggregate counts now include guest hypes. Authenticated viewer
-- state still mirrors auth.uid(); guest viewer state is merged server-side.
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
    select combined.listing_id, sum(combined.hype_count)::bigint as hype_count
      from (
        select h.listing_id, count(*)::bigint as hype_count
          from public.tournament_listing_hypes h
         where h.listing_type = _listing_type
           and h.listing_id in (select r.listing_id from requested r)
         group by h.listing_id
        union all
        select h.listing_id, count(*)::bigint as hype_count
          from public.listing_guest_hypes h
         where h.listing_type = _listing_type
           and h.listing_id in (select r.listing_id from requested r)
         group by h.listing_id
      ) combined
     group by combined.listing_id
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

-- Discovery carries guest-inclusive hype totals so discovery cards and detail
-- pages agree. Default ordering stays exactly as it was.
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
    select combined.listing_type, combined.listing_id, sum(combined.hype_count)::bigint as hype_count
      from (
        select h.listing_type, h.listing_id, count(*)::bigint as hype_count
          from public.tournament_listing_hypes h
         group by h.listing_type, h.listing_id
        union all
        select h.listing_type, h.listing_id, count(*)::bigint as hype_count
          from public.listing_guest_hypes h
         group by h.listing_type, h.listing_id
      ) combined
     group by combined.listing_type, combined.listing_id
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
