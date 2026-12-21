-- Orbiter roster access, narrowly widened (requested by the organizer):
--
-- 1. An Orbiter holding the 'players' permission on a tournament may EDIT the
--    details of players enrolled in that tournament. The player can never be
--    moved to another organization: the row must still belong to the
--    organization of a tournament the Orbiter holds 'players' on.
--    Insert/delete/archive stay staff-only (unchanged policies).
-- 2. An Orbiter holding a live EVENT-level grant with 'players' or 'checkin'
--    may READ that event's event-level (unassigned) registrations, so the
--    event Players tab shows unassigned entries. Tournament-only grants never
--    reach event-level rows.
--
-- No existing policy is changed or dropped.

create or replace function public.orbiter_has_event_permission(
  _event_id uuid,
  _permission public.orbiter_permission
) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.orbiter_tournament_access a
    join public.orbiter_permissions p on p.access_id = a.id
    where a.event_id = _event_id
      and a.user_id = auth.uid()
      and p.permission = _permission
      and public.orbiter_access_is_live(a.status, a.expires_at)
  );
$$;

revoke all on function public.orbiter_has_event_permission(uuid, public.orbiter_permission)
  from public, anon;
grant execute on function public.orbiter_has_event_permission(uuid, public.orbiter_permission)
  to authenticated;

drop policy if exists "players_update_orbiter" on public.players;
create policy "players_update_orbiter" on public.players for update to authenticated
  using (exists (
    select 1 from public.tournament_players tp
    join public.tournaments t on t.id = tp.tournament_id
    where tp.player_id = players.id
      and t.organization_id = players.organization_id
      and public.orbiter_has_permission(tp.tournament_id, 'players')
  ))
  with check (exists (
    select 1 from public.tournament_players tp
    join public.tournaments t on t.id = tp.tournament_id
    where tp.player_id = players.id
      and t.organization_id = players.organization_id
      and public.orbiter_has_permission(tp.tournament_id, 'players')
  ));

drop policy if exists "registrations_select_orbiter_event" on public.registrations;
create policy "registrations_select_orbiter_event" on public.registrations
  for select to authenticated
  using (
    tournament_id is null
    and event_id is not null
    and (
      public.orbiter_has_event_permission(event_id, 'players')
      or public.orbiter_has_event_permission(event_id, 'checkin')
    )
  );

-- Rollback:
-- drop policy if exists "registrations_select_orbiter_event" on public.registrations;
-- drop policy if exists "players_update_orbiter" on public.players;
-- drop function if exists public.orbiter_has_event_permission(uuid, public.orbiter_permission);
