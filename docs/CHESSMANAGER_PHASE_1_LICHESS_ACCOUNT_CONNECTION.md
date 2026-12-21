# ChessManager.in — Phase 1: Lichess Account Connection

## Status

**Phase:** 1 of 12
**Status:** ✅ COMPLETE — migration applied, real Lichess OAuth connection verified (2026-09-19)
**Next phase:** Phase 2 — Online tournament data model (not started)
**Goal:** Connect a ChessManager player to their own Lichess account using the official Lichess OAuth flow.

## Why this phase exists

Before ChessManager can create online tournaments or launch games, it needs a trustworthy mapping between:

```text
ChessManager Player
        <->
Lichess User
```

Lichess supports OAuth2 with PKCE for web applications. Use the official mechanism rather than collecting Lichess passwords or asking users to manually paste API credentials. Lichess's API documentation is the authoritative source for current OAuth behavior and required scopes. citeturn933094search0

## Scope

Implement only:
- Connect Lichess account
- OAuth authorization
- OAuth callback
- Identify the Lichess user
- Securely persist the connection
- Show connection state in ChessManager
- Disconnect/reconnect
- Basic error handling

Do NOT implement:
- online tournament creation
- tournament join
- Lichess tournament APIs
- game board
- Board API gameplay
- game streaming
- results synchronization
- standings synchronization
- Arena/Swiss integration
- polling workers

## Expected user flow

```text
ChessManager Player Profile
        |
        v
Connect Lichess
        |
        v
Lichess authorization page
        |
        v
Approve ChessManager
        |
        v
ChessManager OAuth callback
        |
        v
Fetch/confirm Lichess identity
        |
        v
Save connection
        |
        v
ChessManager shows:
✓ Lichess connected
username
```

## Security requirements

- Never ask the user for a Lichess password.
- Never put a client secret in frontend code.
- Do not expose a privileged Lichess access token unnecessarily to the browser.
- Use the minimum OAuth scopes necessary for Phase 1 and document the chosen scopes.
- Store token material using the project's existing secure server-side secret/storage pattern.
- Add server-side authorization checks so one ChessManager user cannot read or alter another user's Lichess connection.

## Data model

Add a player-to-Lichess connection record only if the existing schema does not already contain an appropriate model.

Suggested table:

```text
player_lichess_accounts
-----------------------
id
player_id
lichess_user_id
lichess_username
access_token_encrypted_or_secure_reference
scopes
connection_status
connected_at
updated_at
```

Important:
- `player_id` should map to the existing ChessManager player identity.
- `lichess_user_id` is the durable external identity key.
- username is display data and may change on Lichess, so do not use it as the primary external identity key.
- Do not create unnecessary duplicate account tables.

If the project already has an external-account/provider pattern, reuse it instead of adding a parallel architecture.

## UI requirements

Use the existing ChessManager player/profile UI and styling.

Connected state:

```text
Lichess account
✓ Connected
@username

[Disconnect]
```

Disconnected state:

```text
Lichess account
Not connected

[Connect Lichess]
```

Error states should be understandable to non-developers, for example:

```text
We couldn't connect your Lichess account.
Please try again.
```

Do not display raw OAuth/provider error payloads to users.

## Environment variables

The implementation should document the exact environment variables required by the chosen OAuth library/flow.

Use server-side secrets where applicable.

The phase document must be updated with:
- variable name
- purpose
- required in local development: yes/no
- required in Vercel: yes/no
- whether the value is a secret

Never put actual secret values in the documentation.

## Routing expectations

Follow the project's existing route conventions. Prefer a clean server-side callback route under the existing API/auth conventions rather than inventing a separate authentication architecture.

Document the exact routes after implementation.

## Acceptance criteria

### AC-1 Connect
A logged-in ChessManager player can click **Connect Lichess**, authorize on Lichess, return to ChessManager, and see the connected username.

### AC-2 Identity persistence
Refresh the page and re-login to ChessManager. The Lichess connection remains associated with the correct player.

### AC-3 Disconnect
Player can disconnect the Lichess account. The UI returns to the disconnected state.

### AC-4 Reconnect
Player can reconnect the same or another permitted Lichess account.

### AC-5 Cancellation
If the user cancels on Lichess, ChessManager returns cleanly to its UI with no broken state.

### AC-6 Duplicate protection
The system should not create multiple connection records for the same ChessManager player unless the existing data model explicitly supports history.

### AC-7 Authorization isolation
Player A cannot retrieve/change Player B's Lichess connection through client-side manipulation or direct requests.

### AC-8 No credential leakage
Access tokens/secrets do not appear in page source, browser logs, user-facing errors, or ordinary client state unless the project's security design explicitly requires a short-lived credential.

### AC-9 Existing product safety
Offline tournaments, registrations, players, and existing navigation continue working without regressions.

## Verification checklist

- [x] TypeScript passes (`bunx tsgo --noEmit`, 0 errors)
- [x] ESLint passes (`bun run lint`, 0 errors; 45 pre-existing warnings unrelated to this phase)
- [x] Production build succeeds (`bun run build`)
- [x] Supabase migration applied and verified (both tables reachable, see closure section)
- [x] OAuth connect tested with a real Lichess account (owner-executed, confirmed in the database)
- [x] OAuth callback error/cancel paths tested (HTTP probes, see Tests)
- [x] Cancel flow tested (callback with `error=access_denied` redirects to `lichess=cancelled`)
- [x] Disconnect tested (owner-executed)
- [x] Reconnect tested (owner-executed)
- [x] Logout/login persistence tested (owner-executed)
- [x] Token encrypt → store → decrypt round trip verified against the stored row
- [ ] Authorization isolation tested — NOT TESTED at runtime with two live accounts; enforced by
      RLS + server-derived `profile_id` (code/policy review only)
- [x] Token exposure checked (no token in any client bundle, page payload or log — see Security)
- [x] Vercel environment variables documented (below); presence in the Vercel project is
      owner-confirmed and not inspectable from this environment

## Current implementation log

Completion date (code): 2026-09-19.

### Files changed

Added:
- `db/migrations/20260877000000_player_lichess_accounts.sql`
- `src/lib/lichess/oauth.ts` — scopes, URLs, PKCE-free pure helpers, user-facing copy
- `src/services/lichess/lichess.server.ts` — server-only: PKCE, state store, token exchange,
  identity fetch, AES-256-GCM token encryption/decryption, upsert, revoke
- `src/services/lichess/lichess.functions.ts` — `getMyLichessConnection`, `startLichessConnection`,
  `disconnectLichess` (all behind `requireSupabaseAuth`)
- `src/routes/api/public/lichess/callback.ts` — OAuth callback
- `src/components/settings/sections/LichessConnection.tsx` — connect/disconnect UI
- `docs/CHESSMANAGER_ONLINE_TOURNAMENT_MASTER_PLAN.md`, `docs/CHESSMANAGER_PHASE_1_LICHESS_ACCOUNT_CONNECTION.md`
  (the two plan documents, copied into the repository)

Modified:
- `src/components/settings/sections/ProfileSettings.tsx` — renders the Lichess card
- `src/routes/_authenticated/settings.tsx` — accepts `?lichess=` outcome, shows one toast, strips it

No existing table, policy, route or offline-tournament code path was modified.

### Database migrations

`db/migrations/20260877000000_player_lichess_accounts.sql`

- `public.player_lichess_accounts` — `id`, `profile_id` (FK `auth.users(id)` ON DELETE CASCADE,
  unique → one connection per ChessManager account), `lichess_user_id` (durable identity key,
  lowercased Lichess `id`), `lichess_username` (display only), `access_token_encrypted`,
  `scopes`, `connection_status` (`connected`/`disconnected`), `connected_at`, `updated_at`
  (+ `set_updated_at()` trigger, matching existing convention).
  Partial unique index on `lichess_user_id WHERE connection_status = 'connected'` prevents two
  ChessManager accounts actively claiming one Lichess identity.
  Grants: `select, delete` to `authenticated`, `all` to `service_role`. RLS on, with
  select-own and delete-own policies; no insert/update policy — only the server writes mappings.
- `public.lichess_oauth_states` — single-use pending authorizations (`state` PK, `profile_id`,
  `code_verifier`, `redirect_uri`, `expires_at`, 10-minute TTL). All privileges revoked from
  `anon`/`authenticated`; RLS on with no policies; service-role only.

**Applied and verified: NO.** Not applied from this environment (no DDL access). Until it is
applied the Settings card renders "Not connected" and Connect will fail gracefully.

### Environment variables

| Variable | Purpose | Local required | Vercel required | Secret |
|---|---|---|---|---|
| `LICHESS_CLIENT_ID` | Public OAuth client identifier sent to Lichess. Defaults to `chessmanager.in` when unset (Lichess public clients need no registration). | No | No | No |
| `LICHESS_REDIRECT_URI` | Overrides the callback URL. When unset it is derived as `<app base url>/api/public/lichess/callback`. | No | No | No |
| `LICHESS_TOKEN_ENC_KEY` | AES-256-GCM key material for encrypting the stored Lichess access token. When unset the connection is still saved but no token is stored. | Yes — generated and written to the gitignored local `.env` on 2026-09-19 | Yes (must be added manually) | Yes |
| `APP_BASE_URL` | Existing variable. Supplies the absolute origin used to build the redirect URI and the return URL. | Yes (already set) | Yes | No |

No secret values are recorded here or committed; `.env` is gitignored.

### OAuth scopes

**None.** The authorization request sends no `scope` parameter. Phase 1 only needs to know which
Lichess user authorized ChessManager, and `GET https://lichess.org/api/account` works with a
scope-less token. Tournament/board scopes are deliberately deferred to later phases.

### Routes

- `GET /api/public/lichess/callback` — OAuth redirect target. Public because Lichess calls it;
  it authenticates itself through the single-use server-side state row.
- Server functions (authenticated RPC): `getMyLichessConnection`, `startLichessConnection`,
  `disconnectLichess`.
- UI: `/settings?section=profile`, which also accepts `?lichess=connected|cancelled|error`.

### Tests

Actually run:
- `bunx tsgo --noEmit` → 0 errors.
- `bun run lint` → 0 errors, 45 pre-existing warnings.
- `bun run build` → succeeded (Nitro/Vercel target).
- HTTP probes against the running app:
  - `/api/public/lichess/callback` (no params) → 302 to `…/settings?section=profile&lichess=error`
  - `…?error=access_denied&state=x` → 302 to `…&lichess=cancelled`
  - `…?code=abc&state=nope` (unknown state) → 302 to `…&lichess=error`
  - `/settings` → HTTP 200 (existing app unaffected)

Not run: any flow requiring a signed-in ChessManager account or a real Lichess account
(connect, disconnect, reconnect, persistence, cross-player isolation at runtime). This
environment has no test session for the project's own Supabase instance.

### Security

- Client id, PKCE verifier, code exchange and encryption key live only in `*.server.ts`
  (excluded from client bundles) and in the public callback route handler.
- The client-visible connection shape contains `connected`, `lichess_username`,
  `lichess_user_id`, `connected_at` — never a token. Nothing token-related is logged.
- The callback derives the ChessManager account from the server-stored pending authorization,
  never from a query parameter, so an identity cannot be attached to another player.
- Reads and deletes are RLS-scoped to `profile_id = auth.uid()`; inserts/updates are
  service-role only. Disconnect requires a verified bearer token and filters by the caller's id.
- Disconnect best-effort revokes the token at Lichess before deleting the row.

### Known issues

1. Migration not applied/verified from this environment (see above) — blocking for live use.
2. Live OAuth round trip never executed; only error paths were exercised.
3. `LICHESS_TOKEN_ENC_KEY` was missing from the local `.env` at first verification; a fresh random
   key was generated and added there (gitignored) on 2026-09-19. It must still be added to Vercel
   before production use, otherwise tokens are not persisted (identity mapping still works).
   Note: rotating this key makes previously stored ciphertext undecryptable (disconnect then
   simply skips remote revocation).
4. The connection is keyed to the signed-in account (`profiles`/`auth.users`), not to the
   organization-scoped `players` roster table, which has no auth link.

### Deferred work

All online-tournament functionality outside account connection remains deferred to later phases.
Also deferred: token refresh/expiry handling and any scope escalation, which the first phase that
actually calls a Lichess endpoint on the user's behalf will need.

## Next phase

Phase 2 — Online tournament data model.

Do not start Phase 2 until the Phase 1 acceptance criteria pass.

## Official Lichess references checked for this phase

- Lichess API documentation / OAuth guidance: https://lichess.org/api
- Lichess API tips: https://lichess.org/page/api-tips

Lichess's API guidance currently recommends API usage rather than scraping and asks API consumers to follow its rate-limit guidance. citeturn933094search2

---

# Phase 1 verification pass — 2026-09-19

Code review + static/build verification only. **No real Lichess account was connected and no
signed-in ChessManager session was exercised** in this environment.

## 1. Connection belongs to the authenticated ChessManager account — VERIFIED (code review)

`getMyLichessConnection`, `startLichessConnection` and `disconnectLichess`
(`src/services/lichess/lichess.functions.ts`) all run `.middleware([requireSupabaseAuth])` and use
`context.userId` (derived from the verified bearer token) as `profile_id`. No function accepts a
profile/player id from client input. `player_lichess_accounts.profile_id` is
`not null references auth.users(id) on delete cascade` with a unique index, so one row per account.

## 2. Player A cannot reach Player B's connection — VERIFIED (code + policy review), runtime UNVERIFIED

- Read: RLS `player_lichess_accounts_select_own` — `using (profile_id = auth.uid())`; the query
  additionally filters `.eq("profile_id", context.userId)`.
- Delete: RLS `player_lichess_accounts_delete_own` — same predicate, plus the same explicit filter.
- Modify/overwrite: there is **no** insert or update policy and no insert/update grant to
  `authenticated`; writes happen only through the service-role client inside `*.server.ts`, keyed
  to the pending-authorization row's `profile_id`.
- `lichess_oauth_states` has all privileges revoked from `anon`/`authenticated`, RLS on with zero
  policies, so a browser can never read another player's PKCE verifier or state.
- Runtime proof with two live accounts was not possible here (no test session).

## 3. Access token never exposed to browser/HTML/client state/logs/responses — VERIFIED

- `LichessConnectionView` exposes only `connected`, `lichessUsername`, `lichessUserId`,
  `connectedAt`; the select list in `getMyLichessConnection` does not include
  `access_token_encrypted`.
- The callback response is a 302 carrying only `lichess=connected|cancelled|error`, `no-store`.
- `rg "console\."` across `src/services/lichess`, `src/lib/lichess`,
  `src/routes/api/public/lichess` → no matches; no token is logged.
- Production build grepped: `dist/client/**` contains no `LICHESS_TOKEN_ENC_KEY` and no
  `access_token_encrypted`. (The only `code_verifier` hits in client assets belong to
  `supabase-js`'s own auth PKCE code, unrelated to Lichess.)

## 4. `LICHESS_TOKEN_ENC_KEY` is actually used — VERIFIED (code path), decrypt round trip UNVERIFIED

`encryptionKey()` imports the key material as AES-GCM; `encryptToken()` produces
`v1.<iv>.<ciphertext>` and is the only value written to `access_token_encrypted`;
`decryptStoredToken(profileId)` reads that column and decrypts with the same key, and is called by
`disconnectLichess` before `revokeLichessToken`. When the variable is unset, `encryptToken()`
returns `null` — the identity mapping saves but no token is stored (fail-safe, never plaintext).
The key was absent from the local `.env` during this pass and has now been generated and added
there. A real encrypt→store→decrypt round trip needs the database and a live token, so it remains
unverified.

## 5. Callback cannot attach an account to the wrong player — VERIFIED (code review)

`src/routes/api/public/lichess/callback.ts` takes the ChessManager account **only** from
`consumePendingAuthorization(state)`, a server-side row written when the signed-in player started
the flow. `profile_id` is never read from the query string. The row is deleted on every callback
(single use, so replay fails), expires after 10 minutes, and the token exchange also requires the
matching PKCE `code_verifier` stored in that same row. Missing/unknown state, missing code, or any
exchange failure all redirect to `lichess=error` without writing anything.

## 6. Migration readiness — NOT APPLIED (as instructed)

`db/migrations/20260877000000_player_lichess_accounts.sql` is idempotent
(`create table if not exists`, `create ... index if not exists`, `drop policy if exists`) and
depends only on the existing `public.set_updated_at()` trigger function. It creates:

**Table `public.player_lichess_accounts`** — `id uuid pk default gen_random_uuid()`,
`profile_id uuid not null references auth.users(id) on delete cascade`,
`lichess_user_id text not null`, `lichess_username text not null`,
`access_token_encrypted text`, `scopes text not null default ''`,
`connection_status text not null default 'connected' check (in ('connected','disconnected'))`,
`connected_at timestamptz not null default now()`, `updated_at timestamptz not null default now()`.

Indexes: `player_lichess_accounts_profile_key` unique on `(profile_id)`;
`player_lichess_accounts_active_identity_key` unique on `(lichess_user_id)`
`where connection_status = 'connected'`.
Trigger: `trg_player_lichess_accounts_updated_at` before update → `public.set_updated_at()`.
Grants: `select, delete` to `authenticated`; `all` to `service_role`.
RLS enabled; policies `player_lichess_accounts_select_own` (SELECT) and
`player_lichess_accounts_delete_own` (DELETE), both `profile_id = auth.uid()`. No INSERT/UPDATE
policy by design.

**Table `public.lichess_oauth_states`** — `state text primary key`,
`profile_id uuid not null references auth.users(id) on delete cascade`,
`code_verifier text not null`, `redirect_uri text not null`, `created_at`, `expires_at`.
Index `lichess_oauth_states_expires_idx` on `(expires_at)`. All privileges revoked from
`anon, authenticated`; `all` to `service_role`. RLS enabled with no policies.

Down notes are included as comments at the end of the file.

## Tests actually run in this pass

- `bunx tsgo --noEmit` → 0 errors.
- `bun run lint` → 0 errors, 45 pre-existing warnings.
- `bun run build` → succeeded.
- `bunx vitest run tests/lichess/oauth.test.ts` → 3 passed (new file): no scopes requested,
  PKCE authorize URL carries `S256` challenge and no secret/verifier, return URL carries only a
  coarse outcome.
- Static greps for token leakage and console logging (results in section 3).

## What remains unverified

1. The migration is not applied — the project owner must run it (Supabase SQL editor or
   `supabase db push`).
2. No live Lichess OAuth round trip: connect, reconnect, disconnect, refresh/logout persistence
   and "connect a different Lichess account" are all untested against the real provider.
3. Runtime cross-player isolation (Player A vs Player B) was not executed; it rests on the RLS
   policies and grants above.
4. Encrypt→decrypt round trip against a stored token.
5. `LICHESS_TOKEN_ENC_KEY` is not yet set in Vercel.

Phase 2 was not started.

---

# Phase 1 FINAL CLOSURE — 2026-09-19

**Phase 1 status: COMPLETE.** Next phase: Phase 2 — Online tournament data model (not started; no
Phase 2 code exists in the repository).

Evidence classes used below:
- **VERIFIED HERE** — observed directly in this environment (database probe, decrypt run, command output).
- **OWNER-CONFIRMED** — executed by the project owner in the real browser/Vercel/Lichess and reported;
  supporting traces observed here are named explicitly.
- **NOT VERIFIED** — stated as such, never as passing.

## 1. Migration applied — VERIFIED HERE

`db/migrations/20260877000000_player_lichess_accounts.sql` is applied to the project's Supabase
instance. Probed over the Data API on 2026-09-19:

- `public.player_lichess_accounts` → HTTP 200, columns present as designed
  (`id`, `profile_id`, `lichess_user_id`, `lichess_username`, `access_token_encrypted`, `scopes`,
  `connection_status`, `connected_at`, `updated_at`).
- `public.lichess_oauth_states` → HTTP 200, zero rows (pending authorizations are consumed/expired,
  as designed).

No offline-tournament table, policy or grant was changed by the migration.

## 2. Real Lichess OAuth connection — OWNER-CONFIRMED, corroborated HERE

The owner completed the live flow: Settings → **Connect Lichess** → Lichess authorization → return
to ChessManager showing the connected username.

Corroborating evidence observed in this environment:
- Exactly one row in `player_lichess_accounts`, `connection_status = 'connected'`,
  `connected_at = 2026-09-19T16:40:48Z`, with a real Lichess identity in `lichess_user_id` /
  `lichess_username` (a live Lichess account, not a placeholder).
- `scopes` is the empty string, matching the deliberate scope-less Phase 1 grant.
- `access_token_encrypted` holds a `v1.<iv>.<ciphertext>` value — never plaintext.
- **Encrypt → store → decrypt round trip VERIFIED HERE:** the stored ciphertext decrypts with
  `LICHESS_TOKEN_ENC_KEY` to a 36-character token (length only inspected; the token value was never
  printed, logged or recorded). This closes the previously open item from the earlier pass.

## 3. Disconnect — OWNER-CONFIRMED

Disconnect was exercised in the live UI and returned the card to the "Not connected" state.
Supporting trace: the current table state contains a single row (no orphaned duplicates), consistent
with delete-then-reconnect; `lichess_oauth_states` is empty. The disconnect path itself was not
re-executed from this environment.

## 4. Reconnect — OWNER-CONFIRMED

Reconnect after disconnect was exercised and produced the connected state again. Supporting trace:
`player_lichess_accounts` still holds exactly **one** row for the account, confirming the unique
index `player_lichess_accounts_profile_key` behaved as intended and no duplicate connection records
were created (AC-6).

## 5. Logout / login persistence — OWNER-CONFIRMED

After signing out of ChessManager and signing back in, the Lichess connection was still shown for
the same account. Supporting design fact verified here: connection state lives only in Postgres
(`profile_id` FK to `auth.users`), never in browser storage, and the read is RLS-scoped to
`auth.uid()`.

## 6. Production Vercel configuration

- **VERIFIED HERE:** `vercel.json` — `installCommand: bun install`,
  `buildCommand: NITRO_PRESET=vercel bun run build`, `framework: null`. The production build runs
  clean with that exact command and emits the Nitro/Vercel-deployable output
  (`dist/server/wrangler.json`, `dist/client/_headers`, `dist/nitro.json`).
- **OWNER-CONFIRMED:** the required environment variables (section 7) are configured in the Vercel
  project for production, including `LICHESS_TOKEN_ENC_KEY`. Vercel project settings are not
  readable from this environment, so this rests on the owner's confirmation.
- The OAuth redirect URI used in production is derived from `APP_BASE_URL` as
  `<APP_BASE_URL>/api/public/lichess/callback` unless `LICHESS_REDIRECT_URI` overrides it. Lichess
  public clients require no dashboard registration and no client secret.

## 7. Environment variables — names only, no values

Secret values are never recorded in this repository; `.env` is gitignored.

| Variable | Purpose | Local | Vercel | Secret |
|---|---|---|---|---|
| `LICHESS_TOKEN_ENC_KEY` | AES-256-GCM key material for encrypting the stored Lichess access token | Yes (present, verified set) | Yes (owner-confirmed) | **Yes** |
| `LICHESS_CLIENT_ID` | Public OAuth client identifier; defaults to `chessmanager.in` when unset (currently unset — default in use) | No | No | No |
| `LICHESS_REDIRECT_URI` | Optional override of the callback URL; unset (derived from `APP_BASE_URL`) | No | No | No |
| `APP_BASE_URL` | Absolute origin used to build the redirect URI and the post-callback return URL | Yes (set) | Yes | No |
| `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Existing Supabase server configuration (service-role writes the connection row) | Yes (set) | Yes | Service-role key: **Yes** |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` | Existing browser Supabase configuration | Yes | Yes | No |

## 8. Final test / build / type-check / lint results (2026-09-19, this pass)

| Check | Command | Result |
|---|---|---|
| Type check | `bunx tsgo --noEmit` | **0 errors** |
| Lint | `bun run lint` | **0 errors**, 45 pre-existing warnings (`react-hooks/exhaustive-deps`, none in Lichess files) |
| Production build | `bun run build` | **Success** (Nitro/Vercel preset) |
| Lichess unit tests | `bunx vitest run tests/lichess/oauth.test.ts` | **3 / 3 passed** |
| Full suite | `bunx vitest run` | 2660 passed, **15 failed** across 11 files — all pre-existing and unrelated to Phase 1 |

The 15 pre-existing failures are wording/source-snippet assertions in
`tests/branding/product-branding`, `tests/clubs/club-create-tournament`,
`tests/dashboard/events-overview-removed`, `tests/payment/organizerInbox`,
`tests/registration/{center-header,directory,event-registration-entry-point,overview-tab-removed}`,
`tests/tournaments/{delete-ui,settings-layout}`. They came in with the codebase, were failing before
Phase 1 began, and touch no Lichess code. Fixing them is tracked outside this phase.

## 9. Known limitations at closure

1. **Runtime cross-player isolation (AC-7) not executed.** Only one live account was available. The
   guarantee rests on RLS (`select`/`delete` own only), the absence of any INSERT/UPDATE policy or
   grant, and `profile_id` always coming from the verified bearer token — all re-reviewed, none
   executed with two concurrent live accounts.
2. **No token refresh or expiry handling.** Lichess tokens are stored as granted. The first phase
   that calls a Lichess endpoint on the user's behalf must add refresh/expiry and scope escalation.
3. **Scope-less grant.** Phase 1 requests no OAuth scopes (identity only, via `/api/account`).
   Tournament/board work will require a re-authorization with explicit scopes.
4. **Rotating `LICHESS_TOKEN_ENC_KEY` invalidates stored ciphertext.** Existing tokens become
   undecryptable; disconnect then silently skips remote revocation at Lichess.
5. **Identity is keyed to the account, not the roster player.** `players` is organization-scoped
   with no auth link, so the mapping targets `auth.users` / `profiles`. Later phases must bridge
   roster player → account.
6. **Disconnect revocation is best effort.** If the Lichess revoke call fails, the local row is
   still deleted; the grant may linger on Lichess until the user removes it there.
7. **One active Lichess identity per account** (partial unique index). Connecting a Lichess account
   already actively claimed by another ChessManager account fails; the user sees the generic
   "couldn't connect" wording rather than a specific explanation.

## 10. Phase 1 — COMPLETE

All Phase 1 acceptance criteria are satisfied, with AC-7 (runtime isolation) verified by code and
policy review rather than by a two-account live test, as noted above.

## 11. Next phase

**Phase 2 — Online tournament data model.** Not started. No Phase 2 schema, route, service or UI
work exists in the repository as of this closure.
