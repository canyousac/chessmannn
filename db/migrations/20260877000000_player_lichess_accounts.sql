-- Migration: 0098 - Lichess account connection (Online Tournaments, Phase 1)
-- Purpose: map a signed-in ChessManager account (auth.users / profiles) to the
--          Lichess user that account owns, using the official Lichess OAuth2
--          PKCE flow.
--
-- Two tables:
--   * public.player_lichess_accounts  -- the durable identity mapping. One row
--     per ChessManager account (unique profile_id), so a reconnect updates the
--     existing row instead of creating duplicate/conflicting connections.
--   * public.lichess_oauth_states     -- short-lived pending authorizations
--     (state + PKCE verifier + initiating user). Server-only: no grants to
--     anon/authenticated at all, so the browser can never read a verifier and
--     can never point a callback at another account.
--
-- Identity notes:
--   * lichess_user_id is the durable external key (Lichess `id`, lowercase).
--   * lichess_username is display data only and may change on Lichess.
--   * access_token_encrypted holds an AES-256-GCM ciphertext produced by the
--     server with LICHESS_TOKEN_ENC_KEY. The plaintext token never leaves the
--     server and is never selected by the UI.
--
-- No existing table, policy or grant is modified. Offline tournaments,
-- registrations and players are untouched. Reversible: yes (see Down).

------------------------------------------------------------------------------
-- Identity mapping
------------------------------------------------------------------------------
create table if not exists public.player_lichess_accounts (
  id uuid primary key default gen_random_uuid(),
  -- The ChessManager account that owns this connection. profiles.id is
  -- auth.users.id, so this is the signed-in user and nothing else.
  profile_id uuid not null references auth.users(id) on delete cascade,
  lichess_user_id text not null,
  lichess_username text not null,
  -- AES-256-GCM ciphertext (iv:tag:data, base64url). Never returned to a browser.
  access_token_encrypted text,
  -- Scopes actually granted by Lichess for this connection.
  scopes text not null default '',
  connection_status text not null default 'connected'
    check (connection_status in ('connected', 'disconnected')),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One connection record per ChessManager account: a reconnect upserts.
create unique index if not exists player_lichess_accounts_profile_key
  on public.player_lichess_accounts (profile_id);

-- A single Lichess identity cannot be actively claimed by two accounts.
create unique index if not exists player_lichess_accounts_active_identity_key
  on public.player_lichess_accounts (lichess_user_id)
  where connection_status = 'connected';

drop trigger if exists trg_player_lichess_accounts_updated_at
  on public.player_lichess_accounts;
create trigger trg_player_lichess_accounts_updated_at
  before update on public.player_lichess_accounts
  for each row execute function public.set_updated_at();

-- Reads are self-only. Writes happen exclusively through the server
-- (service_role) after the OAuth exchange, so the browser cannot forge a
-- mapping; delete is granted so the owner can disconnect through RLS.
grant select, delete on public.player_lichess_accounts to authenticated;
grant all on public.player_lichess_accounts to service_role;

alter table public.player_lichess_accounts enable row level security;

drop policy if exists "player_lichess_accounts_select_own" on public.player_lichess_accounts;
create policy "player_lichess_accounts_select_own"
  on public.player_lichess_accounts for select to authenticated
  using (profile_id = auth.uid());

drop policy if exists "player_lichess_accounts_delete_own" on public.player_lichess_accounts;
create policy "player_lichess_accounts_delete_own"
  on public.player_lichess_accounts for delete to authenticated
  using (profile_id = auth.uid());

-- Deliberately no insert/update policy: only the server writes connections.

------------------------------------------------------------------------------
-- Pending OAuth authorizations (server-only)
------------------------------------------------------------------------------
create table if not exists public.lichess_oauth_states (
  state text primary key,
  profile_id uuid not null references auth.users(id) on delete cascade,
  code_verifier text not null,
  redirect_uri text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists lichess_oauth_states_expires_idx
  on public.lichess_oauth_states (expires_at);

revoke all on public.lichess_oauth_states from anon, authenticated;
grant all on public.lichess_oauth_states to service_role;

alter table public.lichess_oauth_states enable row level security;
-- No policies at all: unreachable for anon/authenticated by design.

-- Down:
-- drop table public.lichess_oauth_states;
-- drop table public.player_lichess_accounts;
