-- Migration: 0100 - Lichess team membership (Online Tournaments, Phase 4)
-- Purpose: record whether a connected ChessManager player is a member of the
--          Lichess team that Swiss tournaments require.
--
-- WHY THIS TABLE EXISTS
--   Lichess restricts Swiss tournaments to members of the team that owns them
--   (https://lichess.org/swiss). Membership therefore becomes a prerequisite
--   ChessManager has to know about before it can show a player as eligible.
--
-- WHAT IT IS NOT
--   * It is NOT a second Lichess identity. The identity mapping stays in
--     public.player_lichess_accounts (Phase 1) and is joined by profile_id.
--     No lichess_user_id / username / token is duplicated here.
--   * It holds NO credentials of any kind.
--   * It is not authoritative: Lichess is. The row is a synchronization and
--     eligibility cache, with last_verified_at recording when it was last
--     reconciled against the official API.
--
-- Arena is unaffected: Lichess imposes no team rule on Arena, and nothing in
-- this migration is consulted for Arena tournaments.

------------------------------------------------------------------------------
-- Status enum
------------------------------------------------------------------------------
do $$
begin
  create type public.lichess_team_membership_status as enum (
    'pending',  -- join request sent; the team reviews admissions
    'member',   -- verified member of the team
    'failed',   -- Lichess refused the join; reason recorded, no retry loop
    'left'      -- was a member, no longer is (reconciliation result)
  );
exception
  when duplicate_object then null;
end
$$;

------------------------------------------------------------------------------
-- Membership / eligibility record
------------------------------------------------------------------------------
create table if not exists public.lichess_team_memberships (
  id uuid primary key default gen_random_uuid(),
  -- The ChessManager account. profiles.id is auth.users.id, so a row always
  -- belongs to exactly one signed-in user and to their own Lichess identity.
  profile_id uuid not null references auth.users(id) on delete cascade,
  -- The Lichess team id this record is about (deployment configured).
  team_id text not null,
  status public.lichess_team_membership_status not null default 'pending',
  -- Short, non-sensitive reason code for a failure. Never a provider payload.
  failure_reason text,
  -- When the status was last confirmed against the official Lichess API.
  last_verified_at timestamptz,
  requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One record per account per team: a re-join updates it rather than stacking.
create unique index if not exists lichess_team_memberships_profile_team_key
  on public.lichess_team_memberships (profile_id, team_id);

create index if not exists lichess_team_memberships_team_idx
  on public.lichess_team_memberships (team_id);

drop trigger if exists trg_lichess_team_memberships_updated_at
  on public.lichess_team_memberships;
create trigger trg_lichess_team_memberships_updated_at
  before update on public.lichess_team_memberships
  for each row execute function public.set_updated_at();

-- Reads are self-only. Writes happen exclusively server-side (service_role)
-- after an official Lichess API call, so a browser cannot declare itself
-- eligible, and an organizer cannot write eligibility for someone else.
grant select on public.lichess_team_memberships to authenticated;
grant all on public.lichess_team_memberships to service_role;

alter table public.lichess_team_memberships enable row level security;

drop policy if exists "lichess_team_memberships_select_own" on public.lichess_team_memberships;
create policy "lichess_team_memberships_select_own"
  on public.lichess_team_memberships for select to authenticated
  using (profile_id = auth.uid());

-- Deliberately no insert/update/delete policy for authenticated: eligibility
-- is a server-verified fact, never a client assertion.

-- Down:
-- drop table public.lichess_team_memberships;
-- drop type public.lichess_team_membership_status;
