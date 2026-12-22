-- Homepage listing requests apply to any existing tournament attached to an organization.
-- Admin approval and publication remain separate, and public discovery is gated by the
-- approved submission state and its explicit publication window. Prepared for review only.
begin;

create or replace function public.academy_request_homepage_listing(_tournament_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  _academy_id uuid;
  _submission_id uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  select t.organization_id
    into _academy_id
    from public.tournaments t
    join public.organizations o on o.id = t.organization_id
   where t.id = _tournament_id;

  if not found or _academy_id is null then
    raise exception using errcode = 'P0001', message = 'tournament_not_eligible';
  end if;

  insert into public.tournament_homepage_submissions(tournament_id, academy_id, requested_by)
  values (_tournament_id, _academy_id, auth.uid())
  on conflict (tournament_id) where status in ('pending','changes_requested','approved') do nothing
  returning id into _submission_id;

  if _submission_id is null then
    raise exception using errcode = 'P0001', message = 'active_submission_exists';
  end if;

  perform public.homepage_listing_append_history(_submission_id, 'submitted', auth.uid(), '{}'::jsonb);
  return _submission_id;
end;
$$;

revoke all on function public.academy_request_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_request_homepage_listing(uuid) to authenticated;

-- A non-member may see only enough of an active request to avoid submitting a duplicate.
-- Requesters and academy members retain the full request history and review details.
create or replace function public.academy_homepage_submission(_tournament_id uuid)
returns table(
  id uuid, tournament_id uuid, status text, publication_state text,
  requested_at timestamptz, reviewed_at timestamptz, rejection_reason text,
  display_from timestamptz, display_until timestamptz, published_at timestamptz,
  withdrawn_at timestamptz, history jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  _academy_id uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  select t.organization_id
    into _academy_id
    from public.tournaments t
    join public.organizations o on o.id = t.organization_id
   where t.id = _tournament_id;

  if not found or _academy_id is null then
    raise exception using errcode = 'P0001', message = 'tournament_not_eligible';
  end if;

  return query
  with visible as (
    select s.*,
      (s.requested_by = auth.uid() or public.is_org_member(_academy_id, 'member')) as can_view_details
    from public.tournament_homepage_submissions s
    where s.tournament_id = _tournament_id
      and s.academy_id = _academy_id
      and (
        s.requested_by = auth.uid()
        or public.is_org_member(_academy_id, 'member')
        or s.status in ('pending','changes_requested','approved')
      )
    order by s.created_at desc
    limit 1
  )
  select s.id, s.tournament_id, s.status, s.publication_state,
    s.requested_at,
    case when s.can_view_details then s.reviewed_at else null end,
    case when s.can_view_details then s.rejection_reason else null end,
    case when s.can_view_details then s.display_from else null end,
    case when s.can_view_details then s.display_until else null end,
    case when s.can_view_details then s.published_at else null end,
    case when s.can_view_details then s.withdrawn_at else null end,
    case when s.can_view_details then coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', h.action,
        'occurred_at', h.occurred_at,
        'reason', h.metadata ->> 'reason'
      ) order by h.occurred_at desc)
      from public.tournament_homepage_submission_history h
      where h.submission_id = s.id
    ), '[]'::jsonb) else '[]'::jsonb end
  from visible s;
end;
$$;

revoke all on function public.academy_homepage_submission(uuid) from public, anon;
grant execute on function public.academy_homepage_submission(uuid) to authenticated;

-- Lifecycle status does not expire or prevent publication of an approved listing.
create or replace function public.homepage_listing_expire_rows()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    update public.tournament_homepage_submissions s
       set status = 'expired', publication_state = 'unpublished', updated_at = now()
     where s.status = 'approved'
       and s.display_until is not null
       and s.display_until <= now()
    returning s.id
  loop
    perform public.homepage_listing_append_history(r.id, 'automatically_expired', null, '{}'::jsonb);
  end loop;
end;
$$;

-- Remove the older automatic-expiration trigger that tied listing visibility to lifecycle status.
drop trigger if exists trg_tournament_homepage_expire_on_lifecycle on public.tournaments;

create or replace function public.admin_publish_homepage_listing(
  _submission_id uuid, _action text, _display_from timestamptz default null,
  _display_until timestamptz default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _submission public.tournament_homepage_submissions;
  _history_action text;
  _tournament_is_public boolean;
begin
  perform public.homepage_listing_assert_admin();
  if _action not in ('publish','schedule','unpublish') then
    raise exception 'invalid publication action' using errcode = '22023';
  end if;
  if _display_until is not null and _display_from is not null and _display_until <= _display_from then
    raise exception 'Display end must be after display start.' using errcode = '22023';
  end if;
  select * into _submission from public.tournament_homepage_submissions s
   where s.id = _submission_id for update;
  if not found then raise exception 'submission not found' using errcode = 'P0002'; end if;
  if _submission.status <> 'approved' then
    raise exception 'only approved submissions can be published or unpublished' using errcode = '42501';
  end if;
  if _action in ('publish','schedule') then
    select t.is_public into _tournament_is_public
      from public.tournaments t
     where t.id = _submission.tournament_id;
    if coalesce(_tournament_is_public, false) is not true then
      raise exception 'tournament must be public before its listing can be published' using errcode = '22023';
    end if;
  end if;
  if _action = 'schedule' and (_display_from is null or _display_from <= now()) then
    raise exception 'Scheduled publication must start in the future.' using errcode = '22023';
  end if;
  if _display_until is not null and _display_until <= now() then
    raise exception 'Display end must be in the future.' using errcode = '22023';
  end if;

  if _action = 'publish' then
    update public.tournament_homepage_submissions
       set publication_state = 'published', display_from = now(), display_until = _display_until,
           published_at = now(), updated_at = now()
     where id = _submission_id;
    _history_action := 'published';
  elsif _action = 'schedule' then
    update public.tournament_homepage_submissions
       set publication_state = 'scheduled', display_from = _display_from,
           display_until = _display_until, updated_at = now()
     where id = _submission_id;
    _history_action := 'scheduled';
  else
    update public.tournament_homepage_submissions
       set publication_state = 'unpublished', display_from = null, display_until = null,
           updated_at = now()
     where id = _submission_id;
    _history_action := 'unpublished';
  end if;
  perform public.homepage_listing_append_history(_submission_id, _history_action, auth.uid(),
    jsonb_build_object('display_from', case when _action = 'publish' then now() else _display_from end,
                       'display_until', _display_until));
end;
$$;
revoke all on function public.admin_publish_homepage_listing(uuid, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_publish_homepage_listing(uuid, text, timestamptz, timestamptz) to authenticated;

create or replace function public.public_tournament_homepage(
  _search text default null, _location text default null, _status text default 'all',
  _format text default null, _date_from date default null, _date_to date default null,
  _limit integer default 12, _offset integer default 0
) returns table(
  submission_id uuid, tournament_id uuid, name text, slug text, pairing_system text,
  num_rounds integer, tournament_status text, start_date date, end_date date,
  venue text, city text, academy_name text, academy_logo text,
  registration_available boolean, total_count bigint
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(char_length(_search),0) > 120 or coalesce(char_length(_location),0) > 120 then
    raise exception 'search filter is too long' using errcode = '22023';
  end if;
  if _status not in ('all','live','upcoming') then
    raise exception 'invalid tournament status filter' using errcode = '22023';
  end if;
  if _date_from is not null and _date_to is not null and _date_to < _date_from then
    raise exception 'invalid date range' using errcode = '22023';
  end if;

  perform public.homepage_listing_expire_rows();

  return query
  with eligible as (
    select s.id as submission_id, t.id as tournament_id, t.name, t.slug,
      t.pairing_system::text as pairing_system, t.num_rounds,
      t.status::text as tournament_status, t.start_date, t.end_date, t.venue,
      coalesce(ev.city, '') as city, o.name as academy_name, o.logo_url as academy_logo,
      exists(select 1 from public.registration_forms rf
        where rf.tournament_id = t.id and rf.status::text = 'published') as registration_available
    from public.tournament_homepage_submissions s
    join public.tournaments t on t.id = s.tournament_id
    join public.organizations o on o.id = s.academy_id
    left join public.events ev on ev.id = t.event_id
    where t.organization_id = s.academy_id
      and s.status = 'approved'
      and (
        (s.publication_state = 'published' and (s.display_from is null or s.display_from <= now()))
        or (s.publication_state = 'scheduled' and s.display_from <= now())
      )
      and (s.display_until is null or now() < s.display_until)
      and t.is_public
      and (_search is null or t.name ilike '%' || _search || '%')
      and (_location is null or coalesce(ev.city, t.venue, '') ilike '%' || _location || '%')
      and (_format is null or t.pairing_system::text = _format)
      and (_date_from is null or t.start_date >= _date_from)
      and (_date_to is null or t.start_date <= _date_to)
      and (
        _status = 'all'
        or (_status = 'live' and t.status::text = 'running')
        or (_status = 'upcoming' and t.status::text <> 'running' and t.start_date >= current_date)
      )
  )
  select e.submission_id, e.tournament_id, e.name, e.slug, e.pairing_system,
    e.num_rounds, e.tournament_status, e.start_date, e.end_date, e.venue,
    e.city, e.academy_name, e.academy_logo, e.registration_available,
    count(*) over()
  from eligible e
  order by case when e.tournament_status = 'running' then 0 else 1 end,
    e.start_date asc nulls last, e.name asc
  limit greatest(1, least(coalesce(_limit,12),40))
  offset greatest(coalesce(_offset,0),0);
end;
$$;
revoke all on function public.public_tournament_homepage(text, text, text, text, date, date, integer, integer) from public;
grant execute on function public.public_tournament_homepage(text, text, text, text, date, date, integer, integer) to anon, authenticated;

commit;
