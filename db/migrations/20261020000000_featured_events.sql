-- Featured relationships are independent of event sections. New tournaments
-- stay standalone; removing a feature never deletes its target.
create table public.featured_events (
  id uuid primary key default gen_random_uuid(),
  source_event_id uuid references public.events(id) on delete cascade,
  source_tournament_id uuid references public.tournaments(id) on delete cascade,
  target_event_id uuid references public.events(id) on delete cascade,
  target_tournament_id uuid references public.tournaments(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(source_event_id, source_tournament_id) = 1),
  check (num_nonnulls(target_event_id, target_tournament_id) = 1),
  check (source_event_id is distinct from target_event_id or source_event_id is null),
  check (source_tournament_id is distinct from target_tournament_id or source_tournament_id is null)
);
grant select, insert, delete on public.featured_events to authenticated;
grant all on public.featured_events to service_role;
alter table public.featured_events enable row level security;
create index featured_events_source_event_idx on public.featured_events(source_event_id);
create index featured_events_source_tournament_idx on public.featured_events(source_tournament_id);

-- Match staff-level creation permissions, never grant an Orbiter creation.
create function public.can_manage_featured_source(_kind text, _id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from (
      select organization_id from public.events where _kind = 'event' and id = _id
      union all
      select organization_id from public.tournaments where _kind = 'tournament' and id = _id
    ) s where public.is_org_member(s.organization_id, 'member') or public.has_role(auth.uid(), 'admin')
  );
$$;
revoke all on function public.can_manage_featured_source(text, uuid) from public, anon;
grant execute on function public.can_manage_featured_source(text, uuid) to authenticated;

create policy featured_events_staff on public.featured_events for all to authenticated
using (public.can_manage_featured_source(
  case when source_event_id is not null then 'event' else 'tournament' end,
  coalesce(source_event_id, source_tournament_id)))
with check (public.can_manage_featured_source(
  case when source_event_id is not null then 'event' else 'tournament' end,
  coalesce(source_event_id, source_tournament_id)));

create function public.list_featured_events(_kind text, _id uuid)
returns table(id uuid, kind text, target_id uuid, name text, slug text, date date, status text, available boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_manage_featured_source(_kind, _id) then raise exception 'Not authorized'; end if;
  return query select f.id, case when e.id is not null then 'event' else 'tournament' end,
    coalesce(e.id,t.id), coalesce(e.name,t.name), coalesce(e.slug,t.slug),
    coalesce(e.start_date,t.start_date), coalesce(e.status::text,t.status::text),
    case when e.id is not null then e.status not in ('draft','archived') else t.is_public and t.status <> 'archived' end
  from public.featured_events f
  left join public.events e on e.id = f.target_event_id
  left join public.tournaments t on t.id = f.target_tournament_id
  where (_kind = 'event' and f.source_event_id = _id) or (_kind = 'tournament' and f.source_tournament_id = _id)
  order by f.created_at, f.id;
end;
$$;
revoke all on function public.list_featured_events(text, uuid) from public, anon;
grant execute on function public.list_featured_events(text, uuid) to authenticated;

-- Atomic creation: an error in either insert rolls back both rows.
create function public.create_featured_event(_source_kind text, _source_id uuid, _kind text, _name text, _date date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _org uuid; _target uuid; _slug text; _link uuid;
begin
  if not public.can_manage_featured_source(_source_kind, _source_id) then raise exception 'Not authorized'; end if;
  if _kind not in ('event','tournament') or char_length(trim(_name)) not between 2 and 60 then raise exception 'Invalid name or type'; end if;
  select organization_id into _org from (
    select organization_id from public.events where _source_kind = 'event' and id = _source_id
    union all select organization_id from public.tournaments where _source_kind = 'tournament' and id = _source_id
  ) s;
  -- Serialize name checks for this organization to avoid concurrent duplicates.
  perform pg_advisory_xact_lock(hashtextextended(_org::text, 0));
  if exists(select 1 from public.events where organization_id = _org and lower(name) = lower(trim(_name)))
    or exists(select 1 from public.tournaments where organization_id = _org and lower(name) = lower(trim(_name)))
    then raise exception 'There is already an event or tournament with this name.'; end if;
  _target := gen_random_uuid();
  _slug := trim(both '-' from regexp_replace(lower(trim(_name)), '[^a-z0-9]+', '-', 'g'));
  _slug := coalesce(nullif(_slug,''),'featured') || '-' || left(_target::text,8);
  if _kind = 'event' then
    insert into public.events(id, organization_id, created_by, name, slug, start_date, end_date, status)
    values (_target,_org,auth.uid(),trim(_name),_slug,_date,_date,'draft');
  else
    insert into public.tournaments(id, organization_id, owner_id, name, slug, num_rounds, pairing_system, status, is_public, start_date, end_date)
    values (_target,_org,auth.uid(),trim(_name),_slug,5,'dutch_swiss','draft',false,_date,_date);
  end if;
  insert into public.featured_events(source_event_id,source_tournament_id,target_event_id,target_tournament_id)
  values (case when _source_kind='event' then _source_id end, case when _source_kind='tournament' then _source_id end,
    case when _kind='event' then _target end, case when _kind='tournament' then _target end) returning id into _link;
  return _link;
end;
$$;
revoke all on function public.create_featured_event(text, uuid, text, text, date) from public, anon;
grant execute on function public.create_featured_event(text, uuid, text, text, date) to authenticated;

-- Anonymous read projects only public targets; drafts remain organizer-only.
-- A published form can expose the source menu without exposing private results.
create function public.public_featured_events(_kind text, _key text)
returns table(id uuid, kind text, target_id uuid, name text, slug text, date date, status text, available boolean)
language plpgsql stable security definer set search_path = public as $$
declare _event uuid; _tournament uuid;
begin
  if _kind = 'event' then
    select e.id into _event from public.events e where e.slug = _key and e.status not in ('draft','archived');
  elsif _kind = 'tournament' then
    select t.id into _tournament from public.tournaments t where t.slug = _key and t.is_public and t.status <> 'archived';
  elsif _kind = 'event-registration' then
    select e.id into _event from public.events e where e.slug = _key and exists (
      select 1 from public.registration_forms r where r.event_id = e.id and r.status in ('published','closed'));
  elsif _kind = 'registration' then
    select r.event_id,r.tournament_id into _event,_tournament from public.registration_forms r
    where r.public_token::text = _key and r.status in ('published','closed');
  end if;
  return query select f.id, case when e.id is not null then 'event' else 'tournament' end,
    coalesce(e.id,t.id), coalesce(e.name,t.name), coalesce(e.slug,t.slug),
    coalesce(e.start_date,t.start_date), coalesce(e.status::text,t.status::text), true
  from public.featured_events f
  left join public.events e on e.id = f.target_event_id
  left join public.tournaments t on t.id = f.target_tournament_id
  where (f.source_event_id = _event or f.source_tournament_id = _tournament)
    and ((e.id is not null and e.status not in ('draft','archived')) or (t.id is not null and t.is_public and t.status <> 'archived'))
  order by f.created_at, f.id;
end;
$$;
revoke all on function public.public_featured_events(text, text) from public;
grant execute on function public.public_featured_events(text, text) to anon, authenticated;