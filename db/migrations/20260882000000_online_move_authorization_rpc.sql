-- Migration: 0082 - one-round-trip authorization for a live online move
--
-- Why: the move hot path proved every permission check that missed the
-- in-process cache cost three separate reads plus the token read. Even issued
-- together, each is a round trip to the database region, and the slowest one
-- sets the floor (measured p95 674-700 ms on real moves). Serverless instances
-- are short-lived and requests are spread across them, so a cache miss is a
-- normal event, not an anomaly: the fix is to make a miss cheap, not to
-- pretend it will not happen.
--
-- What this adds: ONE read-only function that returns exactly the same facts
-- the server already reads, for ONE (profile, tournament) pair, in a single
-- round trip. No rule is moved into the database: the function returns facts,
-- and every accept/refuse decision stays in application code where the tests
-- can see it.
--
-- Security:
--   * SECURITY DEFINER with a pinned search_path, and STABLE (read-only).
--   * EXECUTE is granted to service_role ONLY. anon, authenticated and public
--     are explicitly revoked, so no browser can call it, and the encrypted
--     token column it returns can never be requested by a signed-in user.
--   * The profile id is an argument supplied by the server AFTER it has
--     verified the caller's signed token; the function itself never widens
--     anything: one profile, one tournament, one row.
--   * The token is returned still encrypted. The decryption key lives only in
--     the server process, so the database never holds or emits plaintext.
--
-- Reversible: yes (see Down).

create or replace function public.authorize_online_player(
  p_profile_id uuid,
  p_tournament_id uuid
)
returns table (
  integration_status text,
  provider text,
  external_tournament_id text,
  external_tournament_type text,
  participant_state text,
  participant_external_tournament_id text,
  lichess_username text,
  lichess_user_id text,
  connection_status text,
  scopes text,
  access_token_encrypted text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    i.status::text,
    i.provider::text,
    i.external_tournament_id::text,
    i.external_tournament_type::text,
    p.state::text,
    p.external_tournament_id::text,
    a.lichess_username::text,
    a.lichess_user_id::text,
    a.connection_status::text,
    a.scopes::text,
    a.access_token_encrypted::text
  from (select 1) as anchor
  left join public.online_tournament_integrations i
    on i.tournament_id = p_tournament_id
   and i.status <> 'detached'
  left join public.online_tournament_participants p
    on p.tournament_id = p_tournament_id
   and p.profile_id = p_profile_id
  left join public.player_lichess_accounts a
    on a.profile_id = p_profile_id
  limit 1
$$;

revoke all on function public.authorize_online_player(uuid, uuid) from public;
revoke all on function public.authorize_online_player(uuid, uuid) from anon;
revoke all on function public.authorize_online_player(uuid, uuid) from authenticated;
grant execute on function public.authorize_online_player(uuid, uuid) to service_role;

-- The lookups this function performs are already covered by:
--   online_tournament_integrations (tournament_id)
--   online_tournament_participants unique (tournament_id, profile_id)
--   player_lichess_accounts unique (profile_id)
-- so no new index is required.

-- Down:
--   drop function if exists public.authorize_online_player(uuid, uuid);
