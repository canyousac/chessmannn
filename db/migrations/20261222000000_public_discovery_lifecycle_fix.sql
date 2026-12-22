-- Public discovery reconciliation fix. Prepared for review; not applied by v0.
--
-- Why published tournaments were missing from /tournaments:
-- 1. The tournament branch required `o.kind = 'academy'`. Organisations such as
--    "SS academy" are stored with another org_kind, so their approved and
--    published tournament listings (e.g. "summar") were silently dropped. The
--    event branch already dropped that gate in 20261221160000; this aligns the
--    tournament branch with it.
-- 2. The organizer was joined through `s.academy_id` and required to equal the
--    tournament's organization. Discovery now reads the tournament's own
--    organization, so the card always names the real organizer.
-- 3. Lifecycle was only filtered for the explicit `live`/`upcoming` filters, so
--    `all` (the default, which powers Live + Upcoming discovery) could return
--    drafts and finished tournaments. Discovery now returns only active or
--    upcoming targets: tournaments in `registration`/`running`, events in
--    `published`/`running`.
--
-- Publication eligibility itself is unchanged: approved submission, published
-- or scheduled-due, not unpublished, inside the display window, public target.
-- Registration availability stays informational and never gates visibility.
-- Search now also matches the organizer name, as the discovery search field
-- already promises.

begin;

create or replace function public.public_homepage_discovery(
  _search text default null, _location text default null, _status text default 'all',
  _format text default null, _date_from date default null, _date_to date default null,
  _limit integer default 12, _offset integer default 0
) returns table(
  submission_id uuid, target_type text, tournament_id uuid, event_id uuid,
  name text, slug text, pairing_system text, num_rounds integer, target_status text,
  start_date date, end_date date, venue text, city text, academy_name text,
  academy_logo text, registration_available boolean, section_count integer,
  sections jsonb, banner_url text, total_count bigint
) language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(char_length(_search),0) > 120 or coalesce(char_length(_location),0) > 120 then
    raise exception 'search_filter_too_long' using errcode = '22023';
  end if;
  if _status not in ('all','live','upcoming') then raise exception 'invalid_discovery_status' using errcode = '22023'; end if;
  if _date_from is not null and _date_to is not null and _date_to < _date_from then raise exception 'invalid_date_range' using errcode = '22023'; end if;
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
  )
  select c.*, count(*) over() from candidates c
  order by case when c.target_status = 'running' then 0 else 1 end,
    c.start_date asc nulls last, c.name asc
  limit greatest(1, least(coalesce(_limit,12),40)) offset greatest(coalesce(_offset,0),0);
end;
$$;
revoke all on function public.public_homepage_discovery(text, text, text, text, date, date, integer, integer) from public;
grant execute on function public.public_homepage_discovery(text, text, text, text, date, date, integer, integer) to anon, authenticated;

commit;
