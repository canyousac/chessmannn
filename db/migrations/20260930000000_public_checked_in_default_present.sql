-- Public participant boundary follows "attendance defaults to present".
--
-- The organizer roster and pairing pool treat a registration with NO
-- registration_checkins row as present (src/lib/checkin/attendance.ts
-- isPresent); only an explicit checked_in = false record marks a player absent.
-- The public RPC from migration 20260827000000 still required an explicit
-- checked_in = true row, so players added with "Add player" (approved
-- organizer registrations without a check-in row) were missing from public
-- standings even though the organizer saw them as "Checked in".
--
-- Same projection (player_id only), same grants; only the attendance
-- predicate changes. Additive, read-only, no table or column changes.

create or replace function public.public_tournament_checked_in_players(_tournament_id uuid)
returns table (player_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select distinct r.player_id
  from public.registrations r
  join public.tournaments t on t.id = r.tournament_id
  left join public.registration_checkins c on c.registration_id = r.id
  left join lateral (
    select p.status
    from public.registration_payments p
    where p.registration_id = r.id
    order by p.created_at desc
    limit 1
  ) pay on true
  where r.tournament_id = _tournament_id
    and r.player_id is not null
    and c.checked_in is distinct from false
    and r.status in ('approved', 'checked_in')
    and (pay.status is null or pay.status = 'approved')
    and (
      t.is_public
      or public.is_org_member(t.organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    );
$$;

revoke all on function public.public_tournament_checked_in_players(uuid) from public;
grant execute on function public.public_tournament_checked_in_players(uuid) to anon;
grant execute on function public.public_tournament_checked_in_players(uuid) to authenticated;
grant execute on function public.public_tournament_checked_in_players(uuid) to service_role;

-- Down: re-run db/migrations/20260827000000_public_tournament_checked_in.sql
