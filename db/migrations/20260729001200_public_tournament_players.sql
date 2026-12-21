-- Migration: 0012 - public (anon) player name lookup for public tournaments
-- Purpose: Phase 11 / ADR-0014. The public tournament view needs player names
--          and ratings, but public.players carries PII (email, phone, dob) and
--          therefore has no anon grant. RLS is row-level, not column-level, so
--          a narrow SECURITY DEFINER read function is used instead of opening
--          the table.
--
-- This migration adds NO tables and NO columns. It is additive and read-only.

create or replace function public.public_tournament_players(_tournament_id uuid)
returns table (
  id uuid,
  name text,
  rating int,
  federation text
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.name, p.rating, p.federation
  from public.tournament_players tp
  join public.players p on p.id = tp.player_id
  join public.tournaments t on t.id = tp.tournament_id
  where tp.tournament_id = _tournament_id
    and (
      t.is_public
      or public.is_org_member(t.organization_id, 'member')
      or public.has_role(auth.uid(), 'admin')
    );
$$;

revoke all on function public.public_tournament_players(uuid) from public;
grant execute on function public.public_tournament_players(uuid) to anon;
grant execute on function public.public_tournament_players(uuid) to authenticated;
grant execute on function public.public_tournament_players(uuid) to service_role;

-- Down:
-- drop function public.public_tournament_players(uuid);