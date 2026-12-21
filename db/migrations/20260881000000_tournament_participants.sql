-- Migration: 0081 - tournament participant access link (additive, read-only widening)
--
-- Why: a player who belongs to a different academy than the organizer could
-- not see the online tournament they were invited to. Tournament read
-- authorization was "academy membership, global admin, Orbiter assignment, or
-- public" and had no participant branch at all.
--
-- What this adds:
--   * public.tournament_participants  -- one explicit link row per
--     (tournament, profile). Service-role writes only: the browser holds no
--     insert/update/delete grant, so a player can never grant themselves
--     access and knowing a tournament id alone stays worthless.
--   * public.is_tournament_participant(uuid)  -- security definer check for
--     an ACTIVE link belonging to auth.uid().
--   * READ-ONLY widening: `tournaments_select_auth` and can_read_tournament()
--     gain `or public.is_tournament_participant(...)`.
--
-- What this deliberately does NOT change: can_write_tournament(),
-- is_org_member(), orbiter access, every write policy and every operation
-- permission. A participant can read the one tournament they are linked to
-- and their own lobby/participation row — nothing else, and nothing anywhere
-- can be managed by them.
--
-- Reversible: yes (see Down).

create table if not exists public.tournament_participants (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  profile_id uuid not null references auth.users(id) on delete cascade,
  -- Optional provenance into the existing offline model. Both nullable: an
  -- invited online player may have neither.
  registration_id uuid references public.registrations(id) on delete set null,
  tournament_player_id uuid references public.tournament_players(id) on delete set null,
  -- How the access was granted.
  source text not null default 'invite' check (source in ('registration', 'invite')),
  status text not null default 'active' check (status in ('active', 'revoked')),
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tournament_id, profile_id)
);

create index if not exists tournament_participants_profile_idx
  on public.tournament_participants (profile_id) where status = 'active';
create index if not exists tournament_participants_tournament_idx
  on public.tournament_participants (tournament_id);

-- Read-only for signed-in users; every write goes through the service role.
grant select on public.tournament_participants to authenticated;
grant all on public.tournament_participants to service_role;

alter table public.tournament_participants enable row level security;

-- A player sees their own links. Organizers/staff see the links of the
-- tournaments they may already manage (can_write_tournament is unchanged).
create policy "tournament_participants_select_own" on public.tournament_participants
  for select to authenticated
  using (profile_id = auth.uid());
create policy "tournament_participants_select_staff" on public.tournament_participants
  for select to authenticated
  using (public.can_write_tournament(tournament_id));

------------------------------------------------------------------------------
-- Helper: does the caller hold an active participant link for this tournament?
------------------------------------------------------------------------------
create or replace function public.is_tournament_participant(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournament_participants tp
    where tp.tournament_id = _tournament_id
      and tp.profile_id = auth.uid()
      and tp.status = 'active'
  );
$$;

revoke all on function public.is_tournament_participant(uuid) from public;
grant execute on function public.is_tournament_participant(uuid) to authenticated, service_role;

------------------------------------------------------------------------------
-- Read-only widening. Nothing below grants any write.
------------------------------------------------------------------------------
drop policy if exists "tournaments_select_auth" on public.tournaments;
create policy "tournaments_select_auth" on public.tournaments for select to authenticated
  using (public.is_org_member(organization_id, 'member')
    or public.has_role(auth.uid(), 'admin')
    or public.is_tournament_participant(id)
    or is_public);

create or replace function public.can_read_tournament(_tournament_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = _tournament_id
      and (t.is_public
        or public.is_org_member(t.organization_id, 'member')
        or public.has_role(auth.uid(), 'admin')
        or public.orbiter_has_tournament_access(t.id)
        or public.is_tournament_participant(t.id))
  );
$$;

-- Down:
-- create or replace function public.can_read_tournament(_tournament_id uuid)
-- returns boolean language sql stable security definer set search_path = public as $$
--   select exists (
--     select 1 from public.tournaments t
--     where t.id = _tournament_id
--       and (t.is_public
--         or public.is_org_member(t.organization_id, 'member')
--         or public.has_role(auth.uid(), 'admin')
--         or public.orbiter_has_tournament_access(t.id))
--   );
-- $$;
-- drop policy if exists "tournaments_select_auth" on public.tournaments;
-- create policy "tournaments_select_auth" on public.tournaments for select to authenticated
--   using (public.is_org_member(organization_id, 'member') or public.has_role(auth.uid(), 'admin') or is_public);
-- drop function if exists public.is_tournament_participant(uuid);
-- drop table if exists public.tournament_participants;
