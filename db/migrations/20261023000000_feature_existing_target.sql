-- Feature an EXISTING event or standalone tournament from a featured section.
-- Companion to create_featured_event: no row is created, only the
-- featured_events link. Same staff-level authorization as creation, and the
-- target must belong to the same organization so one workspace can never
-- feature (and thereby publicly expose) another workspace's content.

create function public.feature_existing_target(_source_kind text, _source_id uuid, _target_kind text, _target_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare _source_org uuid; _target_org uuid; _link uuid;
begin
  if not public.can_manage_featured_source(_source_kind, _source_id) then raise exception 'Not authorized'; end if;
  if _target_kind not in ('event','tournament') then raise exception 'Invalid type'; end if;
  select organization_id into _source_org from (
    select organization_id from public.events where _source_kind = 'event' and id = _source_id
    union all select organization_id from public.tournaments where _source_kind = 'tournament' and id = _source_id
  ) s;
  select organization_id into _target_org from (
    select organization_id from public.events where _target_kind = 'event' and id = _target_id
    union all select organization_id from public.tournaments where _target_kind = 'tournament' and id = _target_id
  ) s;
  if _target_org is null then raise exception 'Event or tournament not found'; end if;
  if _target_org is distinct from _source_org then raise exception 'Not authorized'; end if;
  if exists(select 1 from public.featured_events f
    where f.source_event_id is not distinct from (case when _source_kind = 'event' then _source_id end)
      and f.source_tournament_id is not distinct from (case when _source_kind = 'tournament' then _source_id end)
      and f.target_event_id is not distinct from (case when _target_kind = 'event' then _target_id end)
      and f.target_tournament_id is not distinct from (case when _target_kind = 'tournament' then _target_id end)
  ) then raise exception 'Already featured'; end if;
  insert into public.featured_events(source_event_id,source_tournament_id,target_event_id,target_tournament_id)
  values (case when _source_kind='event' then _source_id end, case when _source_kind='tournament' then _source_id end,
    case when _target_kind='event' then _target_id end, case when _target_kind='tournament' then _target_id end) returning id into _link;
  return _link;
end;
$$;
revoke all on function public.feature_existing_target(text, uuid, text, uuid) from public, anon;
grant execute on function public.feature_existing_target(text, uuid, text, uuid) to authenticated;
