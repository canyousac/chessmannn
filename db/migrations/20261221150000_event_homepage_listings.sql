-- Event-level homepage discovery requests. Additive and prepared for review only;
-- do not apply until the linked application deployment is ready.
begin;

create table public.event_homepage_submissions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  academy_id uuid not null references public.organizations(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','changes_requested','rejected','withdrawn','expired','approved')),
  publication_state text not null default 'unpublished'
    check (publication_state in ('unpublished','scheduled','published')),
  requested_by uuid not null references auth.users(id) on delete restrict,
  requested_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason text,
  admin_notes text,
  display_from timestamptz,
  display_until timestamptz,
  published_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_homepage_listing_window_order
    check (display_until is null or display_from is null or display_until > display_from),
  constraint event_homepage_publication_requires_approval
    check (publication_state = 'unpublished' or status = 'approved')
);
create unique index event_homepage_one_active_submission_idx
  on public.event_homepage_submissions(event_id)
  where status in ('pending','changes_requested','approved');
create index event_homepage_status_requested_idx
  on public.event_homepage_submissions(status, requested_at desc);
create index event_homepage_public_window_idx
  on public.event_homepage_submissions(display_from, display_until)
  where status = 'approved' and publication_state in ('published','scheduled');
create index event_homepage_academy_idx
  on public.event_homepage_submissions(academy_id, requested_at desc);

create table public.event_homepage_submission_history (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.event_homepage_submissions(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in (
    'submitted','changes_requested','rejected','resubmitted','approved',
    'scheduled','published','unpublished','withdrawn','automatically_expired'
  )),
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);
create index event_homepage_history_submission_idx
  on public.event_homepage_submission_history(submission_id, occurred_at desc);

alter table public.event_homepage_submissions enable row level security;
alter table public.event_homepage_submission_history enable row level security;
revoke all on public.event_homepage_submissions, public.event_homepage_submission_history from anon, authenticated;
grant all on public.event_homepage_submissions, public.event_homepage_submission_history to service_role;
create policy event_homepage_submission_read on public.event_homepage_submissions
  for select to authenticated
  using (
    requested_by = auth.uid()
    or public.has_role(auth.uid(), 'admin')
    or public.is_org_member(academy_id, 'member')
  );
create policy event_homepage_history_read on public.event_homepage_submission_history
  for select to authenticated
  using (
    exists (
      select 1 from public.event_homepage_submissions s
      where s.id = submission_id
        and (s.requested_by = auth.uid() or public.has_role(auth.uid(), 'admin')
          or public.is_org_member(s.academy_id, 'member'))
    )
  );

create or replace function public.event_homepage_append_history(
  _submission_id uuid, _action text, _actor uuid, _metadata jsonb default '{}'::jsonb
) returns void language sql security definer set search_path = '' as $$
  insert into public.event_homepage_submission_history(submission_id, action, actor_user_id, metadata)
  values (_submission_id, _action, _actor, coalesce(_metadata, '{}'::jsonb));
$$;
revoke all on function public.event_homepage_append_history(uuid, text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.event_homepage_expire_rows()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    update public.event_homepage_submissions s
       set status = 'expired', publication_state = 'unpublished', updated_at = now()
     where s.status = 'approved' and s.display_until is not null and s.display_until <= now()
    returning s.id
  loop
    perform public.event_homepage_append_history(r.id, 'automatically_expired', null, '{}'::jsonb);
  end loop;
end;
$$;
revoke all on function public.event_homepage_expire_rows() from public, anon, authenticated;

create or replace function public.academy_event_homepage_submission(_event_id uuid)
returns table(
  id uuid, event_id uuid, status text, publication_state text,
  requested_at timestamptz, reviewed_at timestamptz, rejection_reason text,
  display_from timestamptz, display_until timestamptz, published_at timestamptz,
  withdrawn_at timestamptz, history jsonb, can_manage_request boolean
) language plpgsql security definer set search_path = '' as $$
declare _academy_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select e.organization_id into _academy_id
    from public.events e join public.organizations o on o.id = e.organization_id
   where e.id = _event_id and o.kind::text = 'academy';
  if _academy_id is null then raise exception 'event_not_eligible' using errcode = 'P0001'; end if;
  return query
  with visible as (
    select s.*, (s.requested_by = auth.uid() or public.is_org_member(_academy_id, 'member')) as can_view_details
      from public.event_homepage_submissions s
     where s.event_id = _event_id and s.academy_id = _academy_id
       and (s.requested_by = auth.uid() or public.is_org_member(_academy_id, 'member')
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
declare _academy_id uuid; _submission_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select e.organization_id into _academy_id
    from public.events e join public.organizations o on o.id = e.organization_id
   where e.id = _event_id and o.kind::text = 'academy';
  if _academy_id is null then raise exception 'event_not_eligible' using errcode = 'P0001'; end if;
  insert into public.event_homepage_submissions(event_id, academy_id, requested_by)
  values (_event_id, _academy_id, auth.uid())
  on conflict (event_id) where status in ('pending','changes_requested','approved') do nothing
  returning id into _submission_id;
  if _submission_id is null then raise exception 'active_submission_exists' using errcode = 'P0001'; end if;
  perform public.event_homepage_append_history(_submission_id, 'submitted', auth.uid(), '{}'::jsonb);
  return _submission_id;
end;
$$;
revoke all on function public.academy_request_event_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_request_event_homepage_listing(uuid) to authenticated;

create or replace function public.academy_resubmit_event_homepage_listing(_submission_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _submission public.event_homepage_submissions;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into _submission from public.event_homepage_submissions s where s.id = _submission_id for update;
  if not found or not (public.is_org_member(_submission.academy_id, 'member') or _submission.requested_by = auth.uid())
     or _submission.status not in ('changes_requested','rejected') then
    raise exception 'submission_cannot_be_resubmitted' using errcode = '42501';
  end if;
  update public.event_homepage_submissions set status = 'pending', publication_state = 'unpublished',
    requested_by = auth.uid(), requested_at = now(), reviewed_by = null, reviewed_at = null,
    rejection_reason = null, admin_notes = null, display_from = null, display_until = null,
    published_at = null, withdrawn_at = null, updated_at = now() where id = _submission_id;
  perform public.event_homepage_append_history(_submission_id, 'resubmitted', auth.uid(), '{}'::jsonb);
end;
$$;
revoke all on function public.academy_resubmit_event_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_resubmit_event_homepage_listing(uuid) to authenticated;

create or replace function public.academy_withdraw_event_homepage_listing(_submission_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _submission public.event_homepage_submissions;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into _submission from public.event_homepage_submissions s where s.id = _submission_id for update;
  if not found or not (public.is_org_member(_submission.academy_id, 'member') or _submission.requested_by = auth.uid())
     or _submission.status not in ('pending','changes_requested','approved') then
    raise exception 'submission_cannot_be_withdrawn' using errcode = '42501';
  end if;
  update public.event_homepage_submissions set status = 'withdrawn', publication_state = 'unpublished',
    withdrawn_at = now(), updated_at = now() where id = _submission_id;
  perform public.event_homepage_append_history(_submission_id, 'withdrawn', auth.uid(), '{}'::jsonb);
end;
$$;
revoke all on function public.academy_withdraw_event_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_withdraw_event_homepage_listing(uuid) to authenticated;

create or replace function public.admin_review_event_homepage_listing(
  _submission_id uuid, _decision text, _reason text default null, _admin_notes text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare _submission public.event_homepage_submissions;
begin
  perform public.homepage_listing_assert_admin();
  if _decision not in ('changes_requested','rejected','approved') then raise exception 'invalid_review_decision' using errcode = '22023'; end if;
  if _decision in ('changes_requested','rejected') and char_length(trim(coalesce(_reason,''))) not between 5 and 2000 then
    raise exception 'A clear explanation is required.' using errcode = '22023';
  end if;
  select * into _submission from public.event_homepage_submissions s where s.id = _submission_id for update;
  if not found or _submission.status <> 'pending' then raise exception 'submission_not_awaiting_review' using errcode = '22023'; end if;
  update public.event_homepage_submissions set status = _decision, publication_state = 'unpublished',
    reviewed_by = auth.uid(), reviewed_at = now(),
    rejection_reason = case when _decision in ('changes_requested','rejected') then trim(_reason) else null end,
    admin_notes = nullif(trim(coalesce(_admin_notes,'')), ''), display_from = null, display_until = null,
    updated_at = now() where id = _submission_id;
  perform public.event_homepage_append_history(_submission_id, _decision, auth.uid(),
    case when _decision = 'approved' then '{}'::jsonb else jsonb_build_object('reason', trim(_reason)) end);
end;
$$;
revoke all on function public.admin_review_event_homepage_listing(uuid, text, text, text) from public, anon;
grant execute on function public.admin_review_event_homepage_listing(uuid, text, text, text) to authenticated;

create or replace function public.admin_publish_event_homepage_listing(
  _submission_id uuid, _action text, _display_from timestamptz default null,
  _display_until timestamptz default null
) returns void language plpgsql security definer set search_path = '' as $$
declare _submission public.event_homepage_submissions; _event_status text; _history_action text;
begin
  perform public.homepage_listing_assert_admin();
  if _action not in ('publish','schedule','unpublish') then raise exception 'invalid_publication_action' using errcode = '22023'; end if;
  if _display_until is not null and _display_from is not null and _display_until <= _display_from then
    raise exception 'Display end must be after display start.' using errcode = '22023';
  end if;
  select * into _submission from public.event_homepage_submissions s where s.id = _submission_id for update;
  if not found or _submission.status <> 'approved' then raise exception 'only_approved_submissions_can_be_published' using errcode = '42501'; end if;
  if _action in ('publish','schedule') then
    select e.status::text into _event_status from public.events e where e.id = _submission.event_id;
    if _event_status is null or _event_status = 'draft' then raise exception 'event_page_must_be_public' using errcode = '22023'; end if;
  end if;
  if _action = 'schedule' and (_display_from is null or _display_from <= now()) then raise exception 'Scheduled publication must start in the future.' using errcode = '22023'; end if;
  if _display_until is not null and _display_until <= now() then raise exception 'Display end must be in the future.' using errcode = '22023'; end if;
  if _action = 'publish' then
    update public.event_homepage_submissions set publication_state = 'published', display_from = now(),
      display_until = _display_until, published_at = now(), updated_at = now() where id = _submission_id;
    _history_action := 'published';
  elsif _action = 'schedule' then
    update public.event_homepage_submissions set publication_state = 'scheduled', display_from = _display_from,
      display_until = _display_until, updated_at = now() where id = _submission_id;
    _history_action := 'scheduled';
  else
    update public.event_homepage_submissions set publication_state = 'unpublished', display_from = null,
      display_until = null, updated_at = now() where id = _submission_id;
    _history_action := 'unpublished';
  end if;
  perform public.event_homepage_append_history(_submission_id, _history_action, auth.uid(),
    jsonb_build_object('display_from', case when _action = 'publish' then now() else _display_from end,
      'display_until', _display_until));
end;
$$;
revoke all on function public.admin_publish_event_homepage_listing(uuid, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_publish_event_homepage_listing(uuid, text, timestamptz, timestamptz) to authenticated;

create or replace function public.admin_event_homepage_listing_history(_submission_id uuid)
returns table(id uuid, action text, actor_user_id uuid, actor_name text, occurred_at timestamptz, metadata jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.homepage_listing_assert_admin();
  return query select h.id, h.action, h.actor_user_id, p.display_name, h.occurred_at, h.metadata
    from public.event_homepage_submission_history h left join public.profiles p on p.id = h.actor_user_id
   where h.submission_id = _submission_id order by h.occurred_at desc;
end;
$$;
revoke all on function public.admin_event_homepage_listing_history(uuid) from public, anon;
grant execute on function public.admin_event_homepage_listing_history(uuid) to authenticated;

create or replace function public.admin_homepage_listings_combined(
  _bucket text, _limit integer default 25, _offset integer default 0
) returns table(
  id uuid, target_type text, tournament_id uuid, event_id uuid, academy_id uuid,
  status text, publication_state text, requested_at timestamptz, reviewed_at timestamptz,
  rejection_reason text, admin_notes text, display_from timestamptz, display_until timestamptz,
  published_at timestamptz, target_name text, slug text, pairing_system text, num_rounds integer,
  target_status text, is_public boolean, start_date date, end_date date, venue text, city text,
  academy_name text, academy_logo text, registration_available boolean,
  section_count integer, sections jsonb, banner_url text, total_count bigint
) language plpgsql security definer set search_path = '' as $$
begin
  perform public.homepage_listing_assert_admin();
  perform public.homepage_listing_expire_rows();
  perform public.event_homepage_expire_rows();
  if _bucket not in ('pending','changes_requested','approved','scheduled','published','rejected','expired') then
    raise exception 'invalid_listing_bucket' using errcode = '22023';
  end if;
  return query
  with combined as (
    select s.id, 'tournament'::text as target_type, s.tournament_id, null::uuid as event_id,
      s.academy_id, s.status, s.publication_state, s.requested_at, s.reviewed_at,
      s.rejection_reason, s.admin_notes, s.display_from, s.display_until, s.published_at,
      t.name as target_name, t.slug, t.pairing_system::text as pairing_system, t.num_rounds,
      t.status::text as target_status, t.is_public, t.start_date, t.end_date, t.venue,
      coalesce(ev.city, '') as city, o.name as academy_name, o.logo_url as academy_logo,
      exists(select 1 from public.registration_forms rf where rf.tournament_id = t.id and rf.status::text = 'published') as registration_available,
      0::integer as section_count, '[]'::jsonb as sections, null::text as banner_url
    from public.tournament_homepage_submissions s
    join public.tournaments t on t.id = s.tournament_id
    join public.organizations o on o.id = s.academy_id
    left join public.events ev on ev.id = t.event_id
    where case _bucket
      when 'pending' then s.status = 'pending'
      when 'changes_requested' then s.status = 'changes_requested'
      when 'approved' then s.status = 'approved' and s.publication_state = 'unpublished'
      when 'scheduled' then s.status = 'approved' and s.publication_state = 'scheduled' and s.display_from > now()
      when 'published' then s.status = 'approved' and (s.publication_state = 'published' or (s.publication_state = 'scheduled' and s.display_from <= now()))
      when 'rejected' then s.status = 'rejected'
      when 'expired' then s.status = 'expired'
      else false end
    union all
    select s.id, 'event'::text, null::uuid, e.id, s.academy_id, s.status, s.publication_state,
      s.requested_at, s.reviewed_at, s.rejection_reason, s.admin_notes, s.display_from,
      s.display_until, s.published_at, e.name, e.slug, null::text, null::integer,
      e.status::text, e.status::text <> 'draft', e.start_date, e.end_date, e.venue,
      coalesce(e.city, ''), o.name, o.logo_url,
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
    where case _bucket
      when 'pending' then s.status = 'pending'
      when 'changes_requested' then s.status = 'changes_requested'
      when 'approved' then s.status = 'approved' and s.publication_state = 'unpublished'
      when 'scheduled' then s.status = 'approved' and s.publication_state = 'scheduled' and s.display_from > now()
      when 'published' then s.status = 'approved' and (s.publication_state = 'published' or (s.publication_state = 'scheduled' and s.display_from <= now()))
      when 'rejected' then s.status = 'rejected'
      when 'expired' then s.status = 'expired'
      else false end
  )
  select c.*, count(*) over() from combined c
  order by c.requested_at desc, c.target_type
  limit greatest(1, least(coalesce(_limit,25),100)) offset greatest(coalesce(_offset,0),0);
end;
$$;
revoke all on function public.admin_homepage_listings_combined(text, integer, integer) from public, anon;
grant execute on function public.admin_homepage_listings_combined(text, integer, integer) to authenticated;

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
      and e.status::text <> 'draft' and o.kind::text = 'academy'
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
