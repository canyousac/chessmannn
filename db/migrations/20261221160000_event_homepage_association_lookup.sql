begin;

-- Event ownership is defined by events.organization_id. Organizations may have
-- any supported org_kind; the event's association is not an eligibility gate.
create or replace function public.academy_event_homepage_submission(_event_id uuid)
returns table(
  id uuid, event_id uuid, status text, publication_state text,
  requested_at timestamptz, reviewed_at timestamptz, rejection_reason text,
  display_from timestamptz, display_until timestamptz, published_at timestamptz,
  withdrawn_at timestamptz, history jsonb, can_manage_request boolean
) language plpgsql security definer set search_path = '' as $$
declare _organization_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  select e.organization_id into _organization_id
    from public.events e
   where e.id = _event_id;
  if not found then raise exception 'event_not_found' using errcode = 'P0001'; end if;
  if _organization_id is null or not exists (
    select 1 from public.organizations o where o.id = _organization_id
  ) then
    raise exception 'event_missing_organization' using errcode = 'P0001';
  end if;

  return query
  with visible as (
    select s.*, (s.requested_by = auth.uid() or public.is_org_member(_organization_id, 'member')) as can_view_details
      from public.event_homepage_submissions s
     where s.event_id = _event_id and s.academy_id = _organization_id
       and (s.requested_by = auth.uid() or public.is_org_member(_organization_id, 'member')
         or s.status in ('pending','changes_requested','approved'))
     order by s.created_at desc limit 1
  )
  select s.id, s.event_id, s.status, s.publication_state, s.requested_at,
    case when s.can_view_details then s.reviewed_at else null end,
    case when s.can_view_details then s.rejection_reason else null end,
    case when s.can_view_details then s.display_from else null end,
    case when s.can_view_details then s.display_until else null end,
    case when s.can_view_details then s.published_at else null end,
    case when s.can_view_details then s.withdrawn_at else null end,
    case when s.can_view_details then coalesce((
      select jsonb_agg(jsonb_build_object('action', h.action, 'occurred_at', h.occurred_at,
        'reason', h.metadata ->> 'reason') order by h.occurred_at desc)
        from public.event_homepage_submission_history h where h.submission_id = s.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    s.can_view_details
  from visible s;
end;
$$;
revoke all on function public.academy_event_homepage_submission(uuid) from public, anon;
grant execute on function public.academy_event_homepage_submission(uuid) to authenticated;

create or replace function public.academy_request_event_homepage_listing(_event_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _organization_id uuid; _submission_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  select e.organization_id into _organization_id
    from public.events e
   where e.id = _event_id;
  if not found then raise exception 'event_not_found' using errcode = 'P0001'; end if;
  if _organization_id is null or not exists (
    select 1 from public.organizations o where o.id = _organization_id
  ) then
    raise exception 'event_missing_organization' using errcode = 'P0001';
  end if;

  insert into public.event_homepage_submissions(event_id, academy_id, requested_by)
  values (_event_id, _organization_id, auth.uid())
  on conflict (event_id) where status in ('pending','changes_requested','approved') do nothing
  returning id into _submission_id;
  if _submission_id is null then raise exception 'active_submission_exists' using errcode = 'P0001'; end if;
  perform public.event_homepage_append_history(_submission_id, 'submitted', auth.uid(), '{}'::jsonb);
  return _submission_id;
end;
$$;
revoke all on function public.academy_request_event_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_request_event_homepage_listing(uuid) to authenticated;

-- Keep the existing standalone tournament eligibility rule intact, but allow
-- event listings for events whose owning organization uses any org_kind.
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
    join public.organizations o on o.id = s.academy_id
    left join public.events ev on ev.id = t.event_id
    where t.organization_id = s.academy_id and s.status = 'approved'
      and s.publication_state in ('published','scheduled')
      and (s.display_from is null or s.display_from <= now())
      and (s.display_until is null or now() < s.display_until)
      and t.is_public and o.kind::text = 'academy'
      and (_search is null or t.name ilike '%' || _search || '%')
      and (_location is null or coalesce(ev.city, t.venue, '') ilike '%' || _location || '%')
      and (_format is null or t.pairing_system::text = _format)
      and not exists (
        select 1 from public.event_homepage_submissions es
         where es.event_id = t.event_id and es.status = 'approved'
           and es.publication_state in ('published','scheduled')
           and (es.display_from is null or es.display_from <= now())
           and (es.display_until is null or now() < es.display_until)
      )
      and (_date_from is null or t.start_date >= _date_from)
      and (_date_to is null or t.start_date <= _date_to)
      and (_status = 'all' or (_status = 'live' and t.status::text = 'running')
        or (_status = 'upcoming' and t.status::text <> 'running' and t.start_date >= current_date))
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
    join public.organizations o on o.id = s.academy_id
    left join lateral (
      select rf.registration_branding from public.registration_forms rf
       where rf.event_id = e.id and rf.status::text = 'published'
       order by rf.updated_at desc limit 1
    ) form_branding on true
    where e.organization_id = s.academy_id and s.status = 'approved'
      and s.publication_state in ('published','scheduled')
      and (s.display_from is null or s.display_from <= now())
      and (s.display_until is null or now() < s.display_until)
      and e.status::text <> 'draft'
      and (_search is null or e.name ilike '%' || _search || '%')
      and (_location is null or concat_ws(' ', e.city, e.venue) ilike '%' || _location || '%')
      and (_date_from is null or e.start_date >= _date_from)
      and (_date_to is null or e.start_date <= _date_to)
      and (_status = 'all' or (_status = 'upcoming' and e.start_date >= current_date)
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
