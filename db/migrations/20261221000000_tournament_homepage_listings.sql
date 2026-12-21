-- Public tournament discovery requests.
-- Prepared for review only; this file is intentionally not applied by v0.
-- Depends on the tracked organizations, tournaments, events, registration_forms,
-- and public.has_role / public.is_org_member definitions.

begin;

create table public.tournament_homepage_submissions (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  academy_id uuid not null references public.organizations(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','changes_requested','rejected','approved','withdrawn','expired')),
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
  constraint homepage_listing_window_order
    check (display_until is null or display_from is null or display_until > display_from),
  constraint homepage_listing_publication_requires_approval
    check (publication_state = 'unpublished' or status = 'approved')
);

create unique index tournament_homepage_one_active_submission_idx
  on public.tournament_homepage_submissions(tournament_id)
  where status in ('pending','changes_requested','approved');
create index tournament_homepage_status_requested_idx
  on public.tournament_homepage_submissions(status, requested_at desc);
create index tournament_homepage_public_window_idx
  on public.tournament_homepage_submissions(display_from, display_until)
  where status = 'approved' and publication_state in ('published','scheduled');
create index tournament_homepage_academy_idx
  on public.tournament_homepage_submissions(academy_id, requested_at desc);

create table public.tournament_homepage_submission_history (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.tournament_homepage_submissions(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in (
    'submitted','changes_requested','rejected','resubmitted','approved',
    'scheduled','published','unpublished','withdrawn','automatically_expired'
  )),
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);
create index tournament_homepage_history_submission_idx
  on public.tournament_homepage_submission_history(submission_id, occurred_at desc);

alter table public.tournament_homepage_submissions enable row level security;
alter table public.tournament_homepage_submission_history enable row level security;

-- Client writes are only possible through the checked RPCs below. Revoke any
-- project-wide default grants before granting the narrow read surface.
revoke all on table public.tournament_homepage_submissions from anon, authenticated;
revoke all on table public.tournament_homepage_submission_history from anon, authenticated;
grant select (

  id, tournament_id, academy_id, status, publication_state, requested_by,
  requested_at, reviewed_at, rejection_reason, display_from, display_until,
  published_at, withdrawn_at, created_at, updated_at
) on public.tournament_homepage_submissions to authenticated;
grant select on public.tournament_homepage_submission_history to authenticated;
grant all on public.tournament_homepage_submissions to service_role;
grant all on public.tournament_homepage_submission_history to service_role;

create policy tournament_homepage_submission_read on public.tournament_homepage_submissions
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or public.is_org_member(academy_id, 'member')
  );
create policy tournament_homepage_history_read on public.tournament_homepage_submission_history
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or exists (
      select 1 from public.tournament_homepage_submissions s
      where s.id = submission_id and public.is_org_member(s.academy_id, 'member')
    )
  );

create or replace function public.homepage_listing_assert_admin()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.homepage_listing_assert_admin() from public, anon, authenticated;
grant execute on function public.homepage_listing_assert_admin() to authenticated;

create or replace function public.homepage_listing_append_history(
  _submission_id uuid, _action text, _actor uuid, _metadata jsonb default '{}'::jsonb
) returns void language sql security definer set search_path = '' as $$
  insert into public.tournament_homepage_submission_history(submission_id, action, actor_user_id, metadata)
  values (_submission_id, _action, _actor, coalesce(_metadata, '{}'::jsonb));
$$;
revoke all on function public.homepage_listing_append_history(uuid, text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.homepage_listing_expire_rows()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    update public.tournament_homepage_submissions s
       set status = 'expired', publication_state = 'unpublished', updated_at = now()
      from public.tournaments t
     where t.id = s.tournament_id
       and s.status = 'approved'
       and (
         (s.display_until is not null and s.display_until <= now())
         or t.status::text in ('finished','archived','cancelled','canceled')
       )
    returning s.id
  loop
    perform public.homepage_listing_append_history(r.id, 'automatically_expired', null, '{}'::jsonb);
  end loop;
end;
$$;
revoke all on function public.homepage_listing_expire_rows() from public, anon, authenticated;

create or replace function public.tournament_homepage_expire_on_lifecycle()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if old.status::text is distinct from new.status::text
     and new.status::text in ('finished','archived','cancelled','canceled') then
    for r in
      update public.tournament_homepage_submissions s
         set status = 'expired', publication_state = 'unpublished', updated_at = now()
       where s.tournament_id = new.id and s.status = 'approved'
      returning s.id
    loop
      perform public.homepage_listing_append_history(r.id, 'automatically_expired', null,
        jsonb_build_object('tournament_status', new.status::text));
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function public.tournament_homepage_expire_on_lifecycle() from public, anon, authenticated;
create trigger trg_tournament_homepage_expire_on_lifecycle
  after update of status on public.tournaments
  for each row execute function public.tournament_homepage_expire_on_lifecycle();

create or replace function public.academy_homepage_submission(_tournament_id uuid)
returns table(
  id uuid, tournament_id uuid, status text, publication_state text,
  requested_at timestamptz, reviewed_at timestamptz, rejection_reason text,
  display_from timestamptz, display_until timestamptz, published_at timestamptz,
  withdrawn_at timestamptz, history jsonb
) language plpgsql security definer set search_path = '' as $$
declare _academy_id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select t.organization_id into _academy_id
    from public.tournaments t
    join public.organizations o on o.id = t.organization_id
   where t.id = _tournament_id and o.kind::text = 'academy';
  if _academy_id is null or not public.is_org_member(_academy_id, 'member') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select s.id, s.tournament_id, s.status, s.publication_state,
    s.requested_at, s.reviewed_at, s.rejection_reason,
    s.display_from, s.display_until, s.published_at, s.withdrawn_at,
    coalesce((select jsonb_agg(jsonb_build_object(
      'action', h.action, 'occurred_at', h.occurred_at,
      'reason', h.metadata ->> 'reason'
    ) order by h.occurred_at desc)
    from public.tournament_homepage_submission_history h where h.submission_id = s.id), '[]'::jsonb)
  from public.tournament_homepage_submissions s
  where s.tournament_id = _tournament_id and s.academy_id = _academy_id
  order by s.created_at desc limit 1;
end;
$$;
revoke all on function public.academy_homepage_submission(uuid) from public, anon;
grant execute on function public.academy_homepage_submission(uuid) to authenticated;

create or replace function public.academy_request_homepage_listing(_tournament_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _academy_id uuid; _id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select t.organization_id into _academy_id
    from public.tournaments t
    join public.organizations o on o.id = t.organization_id
   where t.id = _tournament_id and o.kind::text = 'academy';
  if _academy_id is null or not public.is_org_member(_academy_id, 'member') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.tournament_homepage_submissions(tournament_id, academy_id, requested_by)
  values (_tournament_id, _academy_id, auth.uid())
  on conflict (tournament_id) where status in ('pending','changes_requested','approved') do nothing
  returning id into _id;
  if _id is null then
    select s.id into _id from public.tournament_homepage_submissions s
     where s.tournament_id = _tournament_id
       and s.status in ('pending','changes_requested','approved');
    return _id;
  end if;
  perform public.homepage_listing_append_history(_id, 'submitted', auth.uid(), '{}'::jsonb);
  return _id;
end;
$$;
revoke all on function public.academy_request_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_request_homepage_listing(uuid) to authenticated;

create or replace function public.academy_resubmit_homepage_listing(_submission_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _submission public.tournament_homepage_submissions;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into _submission from public.tournament_homepage_submissions s
   where s.id = _submission_id for update;
  if not found or not public.is_org_member(_submission.academy_id, 'member')
     or _submission.status not in ('changes_requested','rejected') then
    raise exception 'submission cannot be resubmitted' using errcode = '42501';
  end if;
  update public.tournament_homepage_submissions
     set status = 'pending', publication_state = 'unpublished', requested_by = auth.uid(),
         requested_at = now(), reviewed_by = null, reviewed_at = null,
         rejection_reason = null, admin_notes = null, display_from = null,
         display_until = null, published_at = null, withdrawn_at = null, updated_at = now()
   where id = _submission_id;
  perform public.homepage_listing_append_history(_submission_id, 'resubmitted', auth.uid(), '{}'::jsonb);
end;
$$;
revoke all on function public.academy_resubmit_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_resubmit_homepage_listing(uuid) to authenticated;

create or replace function public.academy_withdraw_homepage_listing(_submission_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _submission public.tournament_homepage_submissions;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into _submission from public.tournament_homepage_submissions s
   where s.id = _submission_id for update;
  if not found or not public.is_org_member(_submission.academy_id, 'member')
     or _submission.status not in ('pending','changes_requested','approved') then
    raise exception 'submission cannot be withdrawn' using errcode = '42501';
  end if;
  update public.tournament_homepage_submissions
     set status = 'withdrawn', publication_state = 'unpublished', withdrawn_at = now(), updated_at = now()
   where id = _submission_id;
  perform public.homepage_listing_append_history(_submission_id, 'withdrawn', auth.uid(), '{}'::jsonb);
end;
$$;
revoke all on function public.academy_withdraw_homepage_listing(uuid) from public, anon;
grant execute on function public.academy_withdraw_homepage_listing(uuid) to authenticated;

create or replace function public.admin_review_homepage_listing(
  _submission_id uuid, _decision text, _reason text default null, _admin_notes text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare _submission public.tournament_homepage_submissions; _history_action text;
begin
  perform public.homepage_listing_assert_admin();
  if _decision not in ('changes_requested','rejected','approved') then
    raise exception 'invalid review decision' using errcode = '22023';
  end if;
  if _decision in ('changes_requested','rejected') and char_length(trim(coalesce(_reason,''))) not between 5 and 2000 then
    raise exception 'A clear explanation is required.' using errcode = '22023';
  end if;
  select * into _submission from public.tournament_homepage_submissions s
   where s.id = _submission_id for update;
  if not found or _submission.status <> 'pending' then
    raise exception 'submission is not awaiting review' using errcode = '22023';
  end if;
  update public.tournament_homepage_submissions
     set status = _decision, publication_state = 'unpublished',
         reviewed_by = auth.uid(), reviewed_at = now(),
         rejection_reason = case when _decision in ('changes_requested','rejected') then trim(_reason) else null end,
         admin_notes = nullif(trim(coalesce(_admin_notes,'')), ''),
         display_from = null, display_until = null, updated_at = now()
   where id = _submission_id;
  _history_action := case when _decision = 'approved' then 'approved' else _decision end;
  perform public.homepage_listing_append_history(_submission_id, _history_action, auth.uid(),
    case when _decision = 'approved' then '{}'::jsonb else jsonb_build_object('reason', trim(_reason)) end);
end;
$$;
revoke all on function public.admin_review_homepage_listing(uuid, text, text, text) from public, anon;
grant execute on function public.admin_review_homepage_listing(uuid, text, text, text) to authenticated;

create or replace function public.admin_publish_homepage_listing(
  _submission_id uuid, _action text, _display_from timestamptz default null,
  _display_until timestamptz default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  _submission public.tournament_homepage_submissions;
  _history_action text;
  _tournament_is_public boolean;
  _tournament_status text;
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
  if _action in ('publish','schedule') and _submission.status <> 'approved' then
    raise exception 'only approved submissions can be published' using errcode = '42501';
  end if;
  if _action = 'unpublish' and _submission.status <> 'approved' then
    raise exception 'only approved submissions can be unpublished' using errcode = '42501';
  end if;
  if _action in ('publish','schedule') then
    select t.is_public, t.status::text into _tournament_is_public, _tournament_status
      from public.tournaments t where t.id = _submission.tournament_id;
    if coalesce(_tournament_is_public, false) is not true
       or _tournament_status not in ('registration','running') then
      raise exception 'tournament must be public and open or in progress' using errcode = '22023';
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

create or replace function public.admin_homepage_listing_history(_submission_id uuid)
returns table(id uuid, action text, actor_user_id uuid, actor_name text, occurred_at timestamptz, metadata jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.homepage_listing_assert_admin();
  return query
  select h.id, h.action, h.actor_user_id, p.display_name, h.occurred_at, h.metadata
    from public.tournament_homepage_submission_history h
    left join public.profiles p on p.id = h.actor_user_id
   where h.submission_id = _submission_id
   order by h.occurred_at desc;
end;
$$;
revoke all on function public.admin_homepage_listing_history(uuid) from public, anon;
grant execute on function public.admin_homepage_listing_history(uuid) to authenticated;

create or replace function public.admin_homepage_listings(_bucket text, _limit integer default 25, _offset integer default 0)
returns table(
  id uuid, tournament_id uuid, academy_id uuid, status text, publication_state text,
  requested_at timestamptz, reviewed_at timestamptz, rejection_reason text, admin_notes text,
  display_from timestamptz, display_until timestamptz, published_at timestamptz,
  tournament_name text, slug text, pairing_system text, num_rounds integer, tournament_status text,
  is_public boolean, start_date date, end_date date, venue text, city text,
  academy_name text, academy_logo text, registration_available boolean, total_count bigint
) language plpgsql security definer set search_path = '' as $$
begin
  perform public.homepage_listing_assert_admin();
  perform public.homepage_listing_expire_rows();
  if _bucket not in ('pending','changes_requested','approved','scheduled','published','rejected','expired') then
    raise exception 'invalid listing bucket' using errcode = '22023';
  end if;
  return query
  with rows as (
    select s.id, s.tournament_id, s.academy_id, s.status as submission_status,
      s.publication_state, s.requested_at, s.reviewed_at, s.rejection_reason,
      s.admin_notes, s.display_from, s.display_until, s.published_at,
      t.name as tournament_name, t.slug as tournament_slug,
      t.pairing_system::text as tournament_format, t.num_rounds,
      t.status::text as tournament_lifecycle, t.is_public,
      t.start_date, t.end_date, t.venue, coalesce(ev.city, '') as city,
      o.name as academy_name, o.logo_url as academy_logo,
      exists(select 1 from public.registration_forms rf
        where rf.tournament_id = t.id and rf.status::text = 'published') as registration_available
    from public.tournament_homepage_submissions s
    join public.tournaments t on t.id = s.tournament_id
    join public.organizations o on o.id = s.academy_id
    left join public.events ev on ev.id = t.event_id
    where case _bucket
      when 'pending' then s.status = 'pending'
      when 'changes_requested' then s.status = 'changes_requested'
      when 'approved' then s.status = 'approved' and s.publication_state = 'unpublished'
      when 'scheduled' then s.status = 'approved' and s.publication_state = 'scheduled' and s.display_from > now()
      when 'published' then s.status = 'approved' and (
        s.publication_state = 'published' or
        (s.publication_state = 'scheduled' and s.display_from <= now())
      )
      when 'rejected' then s.status = 'rejected'
      when 'expired' then s.status = 'expired'
      else false
    end
  )
  select r.id, r.tournament_id, r.academy_id, r.submission_status, r.publication_state,
    r.requested_at, r.reviewed_at, r.rejection_reason, r.admin_notes,
    r.display_from, r.display_until, r.published_at,
    r.tournament_name, r.tournament_slug, r.tournament_format, r.num_rounds, r.tournament_lifecycle,
    r.is_public, r.start_date, r.end_date, r.venue, r.city, r.academy_name, r.academy_logo,
    r.registration_available, count(*) over()
  from rows r
  order by r.requested_at desc
  limit greatest(1, least(coalesce(_limit,25),100))
  offset greatest(coalesce(_offset,0),0);
end;
$$;
revoke all on function public.admin_homepage_listings(text, integer, integer) from public, anon;
grant execute on function public.admin_homepage_listings(text, integer, integer) to authenticated;

create or replace function public.public_tournament_homepage(
  _search text default null, _location text default null, _status text default 'all',
  _format text default null, _date_from date default null, _date_to date default null,
  _limit integer default 12, _offset integer default 0
) returns table(
  submission_id uuid, tournament_id uuid, name text, slug text, pairing_system text,
  num_rounds integer, tournament_status text, start_date date, end_date date,
  venue text, city text, academy_name text, academy_logo text,
  registration_available boolean, total_count bigint
) language plpgsql security definer set search_path = '' as $$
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

  -- This public operation may only expire rows for conditions that are
  -- irreversible from the public app: the display window ended or the
  -- tournament lifecycle completed. It cannot modify any other fields.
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
    where s.status = 'approved'
      and (
        (s.publication_state = 'published' and s.display_from <= now())
        or (s.publication_state = 'scheduled' and s.display_from <= now())
      )
      and (s.display_until is null or now() < s.display_until)
      and t.is_public
      and t.status::text in ('registration','running')
      and t.status::text not in ('finished','archived','cancelled','canceled')
      and t.start_date is not null
      and o.kind::text = 'academy'
      and exists (
        select 1 from public.organization_members m
         where m.organization_id = o.id and m.status::text = 'active'
           and m.role::text in ('owner','admin')
      )
      and (t.status::text = 'running' or (t.status::text = 'registration' and t.start_date >= current_date))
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
    e.start_date asc, e.name asc
  limit greatest(1, least(coalesce(_limit,12),40))
  offset greatest(coalesce(_offset,0),0);
end;
$$;
revoke all on function public.public_tournament_homepage(text, text, text, text, date, date, integer, integer) from public;
grant execute on function public.public_tournament_homepage(text, text, text, text, date, date, integer, integer) to anon, authenticated;

commit;
