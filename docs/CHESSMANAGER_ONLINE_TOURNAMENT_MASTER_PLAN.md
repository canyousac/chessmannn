# ChessManager.in — Online Tournament Master Plan

## Purpose

This document is the source-of-truth handoff for building online tournaments in ChessManager.in using Lichess as the underlying online chess infrastructure.

It is intentionally written so work can continue from a new Lovable account without depending on previous chat history.

## Product principle

ChessManager.in remains the academy, player, registration, branding, organizer, tournament-history and presentation layer.

Lichess remains the online chess infrastructure for:
- tournament execution
- pairing
- chess games
- legal move validation
- chess clocks
- game state
- resignation/draw/timeout
- game results
- official tournament standings

Do not recreate chess-server functionality inside ChessManager.

## Current ChessManager context

Existing platform capabilities include:
- academies
- players
- offline tournaments
- tournament creation and management
- registrations
- rounds
- pairings
- results
- standings
- notifications
- tournament history
- payments
- WhatsApp notification campaigns
- check-in and related organizer workflows

Current product navigation is intentionally minimal. Tournaments are the primary tournament area; Events are grouping/context rather than a separate primary destination.

Current stack:
- TanStack Start
- React 19
- Vite 7
- Tailwind CSS v4
- Supabase
- Vercel

Existing performance conventions should remain in place:
- React Query caching
- skeleton loading states
- friendly retryable errors
- mutation loading states
- avoid unnecessary repeated database reads

## Online tournament target architecture

```text
Player
  |
  v
ChessManager.in
  |
  | OAuth / API
  v
Lichess
  |
  +-- Tournament engine
  +-- Pairing
  +-- Games
  +-- Legal moves
  +-- Clock
  +-- Game state
  +-- Results
  +-- Official standings
```

For live games, avoid polling from every browser. Use Lichess-supported streaming/API mechanisms. Tournament-level state should be synchronized centrally and presented through ChessManager.

## Database direction

Keep existing tournament/player/registration/round/pairing/result/standings models.

Add integration entities only where necessary:

### player_lichess_accounts
Suggested fields:
- player_id
- lichess_user_id
- lichess_username
- connected_at
- updated_at
- connection_status

### online_tournament_integrations
Suggested fields:
- tournament_id
- provider
- external_tournament_id
- external_tournament_type
- status
- created_at
- updated_at

### online_games
Suggested fields:
- tournament_id
- round_id
- pairing_id
- lichess_game_id
- white_player_id
- black_player_id
- status
- result
- started_at
- finished_at
- updated_at

Do not introduce all tables in the first phase. Add only what the current phase needs.

# Phase roadmap

## Phase 0 — Architecture and guardrails
Status: Planned

Objective:
- freeze ownership boundaries
- define online/offline separation
- define provider abstraction
- document security and token handling
- define proof-of-concept acceptance criteria

Exit criteria:
- architecture documented
- offline tournaments remain untouched
- Lichess is treated as external provider

## Phase 1 — Lichess account connection
Status: ✅ COMPLETE — 2026-09-19 (migration applied; real Lichess OAuth connect, disconnect, reconnect and logout/login persistence verified)

Objective:
- let a ChessManager player connect their own Lichess account through official OAuth
- securely persist the Lichess identity
- show connected/disconnected state in ChessManager

Scope:
- OAuth authorization flow
- callback handling
- identity lookup
- secure token persistence
- connect/disconnect UI
- basic error states

Not in scope:
- tournament creation
- tournament joining
- game board
- live streaming
- standings
- pairing

Exit criteria:
- a test player can connect a Lichess account
- ChessManager stores the correct Lichess user identity
- refresh/login preserves the connection state
- disconnect/reconnect works
- no token secrets are exposed to the browser unnecessarily

## Phase 2 — Online tournament data model
Status: ✅ **COMPLETE — 2026-09-19.** Migration applied and verified in the live database (the
`mode` column, both new enums and `public.online_tournament_integrations` with all nine columns
were read back over the Data API). Creation/persistence verified against production: the online
tournament **"Summer Open championship"** (id `3cfa3daf-3e17-40b8-9e17-04182a448eeb`,
`mode = 'online'`, `status = 'draft'`, created 2026-09-19) was read back and re-confirmed on a
fresh second read; the 5 pre-existing offline tournaments remain intact;
`online_tournament_integrations` remains empty (by design — Phase 2 writes no placeholder); no
Lichess API/service was contacted. Tests 13/13, type check clean, lint clean, production build
successful; the 14 full-suite failures are the known pre-existing baseline, none new.
Detail: `CHESSMANAGER_PHASE_2_ONLINE_TOURNAMENT_DATA_MODEL.md`


Objective:
- add online/offline mode cleanly
- add provider integration records
- extend tournament UI minimally

Delivered:
- `public.tournaments.mode` (`tournament_mode` enum: offline | online, NOT NULL DEFAULT 'offline')
- `public.online_tournament_integrations` with provider / external id / external type / status /
  jsonb metadata, one live integration per tournament, RLS via the existing
  `can_read_tournament` / `can_write_tournament` helpers, no token column
- application types (`src/services/online/online-tournaments.types.ts`), tournament schema/service
  `mode` support, and a "Tournament type: Offline | Online" radio in the existing creation dialog
- 13 new tests (`tests/online/online-tournament-data-model.test.ts`), all passing

Deliberately not built: Lichess API client, tournament creation, enrollment, gameplay, streaming,
standings sync, polling worker, and any read/write service against the new table.

Remaining before COMPLETE: none.
- ~~apply the migration to Supabase~~ — done and verified 2026-09-19
- ~~create one online tournament that actually persists with `mode = 'online'`~~ — done and verified
  2026-09-19 ("Summer Open championship", `3cfa3daf-3e17-40b8-9e17-04182a448eeb`); the 5 existing
  offline tournaments are unaffected


Exit criteria:
- create an online tournament without affecting offline tournaments

## Phase 3 — Lichess tournament creation
Status: ✅ **COMPLETE — 2026-09-20.** Real browser verification succeeded: the organizer authorized
`tournament:write` in a real browser flow and created a real Lichess Arena tournament from
ChessManager — **Summer Open championship Arena**, external ID **`8u3UBR4d`**
(https://lichess.org/tournament/8u3UBR4d, organizer msiva5717). Direct service-role reads of the
production database confirmed the mapping: exactly one `online_tournament_integrations` row for
ChessManager tournament `3cfa3daf-3e17-40b8-9e17-04182a448eeb`, `provider = 'lichess'`,
`external_tournament_id = '8u3UBR4d'`, `external_tournament_type = 'arena'`, `status = 'linked'`;
the mapping persists across fresh reads, re-opening the tournament created no duplicate, and no
duplicate integration rows exist (the table holds exactly 1 row). The earlier root cause — the
implementation had incorrectly expected Lichess to return the granted OAuth scope in the callback —
was fixed by recording the requested permission against ChessManager's single-use server-minted
authorization state instead. Code-side checks at closure: 61 Lichess-related tests passing
(including 10 new authorization/create tests), type check clean, lint clean (45 pre-existing
warnings), production build successful; the full suite's 14 failures are the pre-existing
baseline. **Swiss remains a documented decision gate and is not implemented** — it is blocked by a
Lichess platform prerequisite (below). Arena exists only as a technically labeled provisioning
smoke test, never as the final production format.

Objective:
- create the external Lichess tournament from ChessManager
- save the external tournament ID
- avoid duplicate external tournaments on retries

Format finding (corrects the earlier "Swiss first" note):
- Arena: `POST /api/tournament` — any account with a `tournament:write` token
- Swiss: `POST /api/swiss/new/{teamId}` — **team leaders only**; Swiss on Lichess always belongs to
  a team, and there is no team-less Swiss endpoint (https://lichess.org/swiss)
- ChessManager has no Lichess team and `LICHESS_SWISS_TEAM_ID` is unset → Swiss stays closed until
  a team exists, the organizer is a leader of it, and `team:lead` is granted by re-authorization

OAuth scopes: `tournament:write` only, requested by explicit organizer re-authorization. Phase 1's
scope-less player grant is unchanged; tokens stay encrypted server-side and are never stored on the
integration row or exposed to the browser.

Exit criteria:
- one ChessManager tournament maps to exactly one Lichess tournament — **verified against real
  Lichess 2026-09-20** (external ID `8u3UBR4d`; single mapping row; refresh/reopen created no
  duplicate)

Detail: `CHESSMANAGER_PHASE_3_LICHESS_TOURNAMENT_PROVISIONING.md`.

## Phase 4 — Player enrollment and Lichess mapping
Status: Planned

Objective:
- determine which registered players are ready
- require valid Lichess connection before online participation
- enroll/map participants safely

Exit criteria:
- organizer can see registered vs Lichess-ready players

## Phase 5 — Online tournament lobby
Status: ✅ **COMPLETE — 2026-09-20.** Real-world verified end to end: the test player
(mangalisivapullaiah@gmail.com / Lichess `sivapullaiahmangali`) opened the cross-academy
tournament *Summer Open championship* (`3cfa3daf-3e17-40b8-9e17-04182a448eeb`), had Lichess
connected, eligibility READY and permission ALLOWED, and joined Arena `P4BQc5uz`
(https://lichess.org/tournament/P4BQc5uz) from the ChessManager lobby. See the final verification
record at the end of this document and §18 of the Phase 5 document.

Objective:
- provide a ChessManager-first pre-game lobby
- show readiness and tournament state
- keep users primarily on ChessManager.in

Exit criteria:
- players can enter an online tournament from ChessManager and reach a ready state — **met**

## Phase 6 — Two-player live-game proof of concept
Status: **IMPLEMENTED — awaiting the live two-player verification** / Critical gate
(decision gate still OPEN; see `CHESSMANAGER_PHASE_6_LIVE_GAME_POC.md`)

Objective:
- prove a live Lichess-backed game can be played through the ChessManager experience

Test:
- two players
- move submission
- live state updates
- clocks
- resignation
- draw
- timeout
- refresh/reconnect

Hard gate:
- validate the exact time controls and tournament context supported by the Lichess Board API before committing to production game UX
- note from Phase 3 verification: the test tournament was **3+2 Blitz** — the production ChessManager-hosted gameplay time control must be separately validated against Lichess's Board API

Exit criteria:
- two ChessManager users can play a real Lichess-backed game successfully

## Phase 7 — ChessManager game UI
Status: **IMPLEMENTED — automated verification complete; live two-player verification pending**

Objective:
- make the board/game screen feel native to ChessManager
- use Lichess as the game authority
- provide clear reconnection and game status UX

Exit criteria:
- native ChessManager game experience implemented without manual Lichess navigation; real two-player acceptance remains **NOT VERIFIED**
- handoff: `CHESSMANAGER_PHASE_7_NATIVE_GAME_EXPERIENCE.md`

## Phase 8 — Results and standings synchronization
Status: IMPLEMENTED — migration apply, CRON_SECRET, and live two-player verification pending.
See `docs/CHESSMANAGER_PHASE_8_RESULT_SYNC.md`.

Objective:
- synchronize completed game results into ChessManager
- present tournament standings without per-browser polling

Preferred direction:
- central synchronization
- Supabase as ChessManager presentation/cache layer

Exit criteria:
- completed Lichess games consistently appear in ChessManager results/standings

## Phase 9 — Full online tournament workflow
Status: Planned

Objective:
- complete organizer and player lifecycle

Flow:
- create
- configure
- register
- verify player readiness
- start
- round/game
- result
- standings
- next round
- completion

Exit criteria:
- a complete Swiss tournament can run end to end

## Phase 10 — Recovery, edge cases and operational hardening
Status: Planned

Cover:
- browser refresh
- reconnect
- duplicate tabs
- OAuth revoked
- missing Lichess account
- player withdrawal
- stale games
- API errors
- rate limiting
- tournament termination
- no-show handling
- partial synchronization

Exit criteria:
- graceful failure instead of broken screens

## Phase 11 — Scale testing
Status: Planned

Progressive load testing:
- 2 players
- 10
- 20
- 50
- 100
- 250
- 500

Measure:
- API request volume
- concurrent streaming connections
- Supabase reads/writes
- Supabase Realtime usage
- Vercel execution
- Lichess rate-limit behavior
- browser performance
- synchronization latency

Exit criteria:
- no unnecessary request multiplication
- known operational limits documented

## Phase 12 — Production rollout
Status: Planned

Rollout:
- internal testing
- small academy pilot
- larger pilot
- production

Use feature flags so online functionality cannot destabilize offline tournaments.

# Phase handoff protocol

Every completed phase must update a phase document with:
1. Phase objective
2. Scope implemented
3. Files/components created or changed
4. Database migrations created/applied
5. Environment variables added/changed
6. API endpoints/integration behavior
7. UI changes
8. Tests executed and results
9. Known limitations
10. Known bugs
11. Follow-up work deliberately deferred
12. Exact next-phase instructions
13. Rollback notes when relevant
14. Deployment status
15. Date/status

A new Lovable account must be able to open the phase document and continue from it without guessing.

# Rules for Lovable implementation prompts

Every future Lovable prompt should:
- reference this master plan
- state the exact phase
- stay within phase scope
- preserve offline tournament behavior
- inspect existing code before changing it
- reuse existing design system/components where possible
- avoid creating duplicate routes or parallel implementations
- create migrations in the project's normal migration directory
- never claim a migration is applied unless verified
- report exact files changed
- report test/build/lint status
- update the relevant phase document
- stop after the phase acceptance criteria are met

# Current state

Current phase: **Phase 3 — Lichess tournament creation: ✅ COMPLETE — 2026-09-20.** The
provisioning path is implemented end to end (organizer re-authorization for `tournament:write`,
server-side Lichess provider with request serialization and 429 back-off, idempotent persistence
into Phase 2's `online_tournament_integrations`, and one organizer control on the online
tournament page) and is now **verified against real Lichess**:

- **Real browser authorization succeeded** and **real Lichess Arena tournament creation
  succeeded**: Summer Open championship Arena, external ID **`8u3UBR4d`**
  (https://lichess.org/tournament/8u3UBR4d, organizer msiva5717) for ChessManager tournament
  "Summer Open championship" (`3cfa3daf-3e17-40b8-9e17-04182a448eeb`).
- **Database mapping verified** by direct service-role reads (RLS bypassed): exactly one
  `online_tournament_integrations` row, `provider = 'lichess'`,
  `external_tournament_id = '8u3UBR4d'`, `external_tournament_type = 'arena'`,
  `status = 'linked'`; the mapping persists across fresh reads; re-opening the tournament created
  no duplicate; no duplicate integration rows exist (the table holds exactly 1 row).
- Authorization fix that unblocked this: the code previously expected Lichess to return the
  granted OAuth scope in the callback; it now records the requested permission against its
  single-use server-minted authorization state instead. UI states: Authorization required →
  Authorization complete → Create on Lichess → Tournament created. Permission failure requires
  reauthorization, writes no fake integration record, and never auto-retries.
- Code-side checks at closure: 61/61 Lichess-related tests (including 10 new
  authorization/create tests), type check 0 errors, lint 0 errors (45 pre-existing warnings),
  production build success, full-suite baseline unchanged at 14 pre-existing failures with no new
  failures.
- **Swiss remains a documented decision gate and is not implemented.** Arena is a labeled
  provisioning smoke test only and is not the production format.
- **Future Phase 6 consideration:** the verified test tournament is **3+2 Blitz**; the production
  ChessManager-hosted gameplay time control must be separately validated against Lichess's Board
  API.

Previous phases completed: Phase 1 (Lichess account connection), Phase 2 (online tournament data model), Phase 3 (Lichess tournament creation).

Next phase: **Phase 4 — Player enrollment and Lichess mapping.** Not started; **do not start
Phase 4 automatically** — it begins only on an explicit instruction from the owner. No enrollment,
gameplay, Board API, streaming, result-sync, standings-sync or polling code exists in the
repository.

Phase 2 verification 2026-09-19 (full detail in `CHESSMANAGER_PHASE_2_ONLINE_TOURNAMENT_DATA_MODEL.md`):
- Migration **applied and verified** over the Data API: `tournaments.mode` selectable;
  `tournament_mode` and `online_integration_status` reject unknown values with SQLSTATE 22P02 (the
  enums exist); `public.online_tournament_integrations` returns HTTP 200 for all nine columns.
- `online_tournament_integrations` is **empty (0 rows)** — expected: Phase 2 writes no placeholder.
- **Online tournament creation verified against production:** "Summer Open championship"
  (`3cfa3daf-3e17-40b8-9e17-04182a448eeb`), `mode = 'online'`, `status = 'draft'`, created
  2026-09-19, re-confirmed on a fresh second read. The 5 pre-existing offline tournaments remain
  intact (`mode = 'offline'`, unchanged) and `/tournaments` renders (HTTP 200).
- Environment recovery note (not an application defect): the sandbox's untracked `.env` was lost in
  a sandbox reset and restored from the owner-supplied copy before verification; no secret values
  were printed or recorded.
- No Lichess activity from Phase 2: `player_lichess_accounts` still holds exactly the one Phase 1
  connection; no Lichess tournament exists and no provider code path exists to create one.
- `bunx tsgo --noEmit` 0 errors; `bun run lint` 0 errors (45 pre-existing warnings);
  `bun run build` (Vercel preset) success; `bunx vitest run tests/online` 13/13 passed.
- Full suite 2674 passed / 14 failed — **no newly introduced failures**; all 14 belong to the
  pre-existing baseline recorded at Phase 1 closure.
- Known limitations at this point: no integration
  row is written yet (Phase 3 writes them); no service or UI reads
  `online_tournament_integrations`; mode is not editable after creation; rounds/pairings/results are
  mode-agnostic; the new table's RLS was not exercised at runtime (no authenticated session was
  available in the verification environment).


Phase 1 final closure 2026-09-19 (full detail in `CHESSMANAGER_PHASE_1_LICHESS_ACCOUNT_CONNECTION.md`):
- Migration `20260877000000_player_lichess_accounts.sql` **applied and verified** — both
  `public.player_lichess_accounts` and `public.lichess_oauth_states` reachable over the Data API.
- **Real Lichess OAuth connection verified** (owner-executed in the live UI): one row with a real
  Lichess identity, `connection_status = 'connected'`, empty `scopes` (scope-less Phase 1 grant),
  and an encrypted token. The encrypt → store → decrypt round trip was verified directly against
  the stored ciphertext using `LICHESS_TOKEN_ENC_KEY`; the token value was never printed or logged.
- **Disconnect, reconnect and logout/login persistence verified** (owner-executed). Reconnect left
  exactly one connection row, confirming the per-account unique index prevents duplicates.
- **Production Vercel configuration verified:** `vercel.json` (`bun install`,
  `NITRO_PRESET=vercel bun run build`, `framework: null`) and a clean Nitro/Vercel build output.
  Presence of the environment variables in the Vercel project is owner-confirmed; Vercel settings
  are not readable from the build environment.
- Environment variable **names** recorded in the phase document (no values, ever):
  `LICHESS_TOKEN_ENC_KEY` (secret), `LICHESS_CLIENT_ID`, `LICHESS_REDIRECT_URI`, `APP_BASE_URL`,
  plus the existing `SUPABASE_*` / `VITE_SUPABASE_*` variables.
- Final checks: `bunx tsgo --noEmit` 0 errors; `bun run lint` 0 errors (45 pre-existing warnings);
  `bun run build` success; `bunx vitest run tests/lichess/oauth.test.ts` 3/3 passed; full suite
  2660 passed / 15 failed across 11 files — all pre-existing, unrelated to Phase 1.

Known limitations carried out of Phase 1:
- Runtime cross-player isolation (Player A vs Player B) was **not** executed with two live accounts;
  it rests on RLS select/delete-own policies, the absence of any INSERT/UPDATE policy or grant, and
  `profile_id` always coming from the verified bearer token.
- No token refresh/expiry handling and no OAuth scopes are requested yet; the first phase that calls
  a Lichess endpoint on the user's behalf must add both (re-authorization with explicit scopes).
- Rotating `LICHESS_TOKEN_ENC_KEY` makes stored ciphertext undecryptable; disconnect then skips
  remote revocation. Disconnect revocation at Lichess is best effort.
- `players` is organization-scoped with no auth link, so the Lichess mapping is keyed to the
  authenticated account (`profiles`/`auth.users`). Later phases that pair a roster player with a
  Lichess identity must bridge roster player -> account.
- Lichess public OAuth clients need no registration and no client secret; the only true secret in
  this phase is the token encryption key.
- One active Lichess identity per ChessManager account (partial unique index); a contested identity
  surfaces as the generic "couldn't connect" message.
- 15 pre-existing test failures remain in the codebase, outside this phase's scope.

---

## Phase 4 status update — 2026-09-20 (UTC)

Phase 4 remains **IMPLEMENTED, NOT COMPLETE**.

Closed this run: the Lichess team `chessmanagerin` exists and is open, `LICHESS_SWISS_TEAM_ID` is
configured, and the `lichess_team_memberships` migration is confirmed applied by a live
service-role read (HTTP 200, zero rows).

Still open: the real second-player eligibility test. Only the organizer `msiva5717` has a linked
Lichess identity, so no membership has been attempted. A second real Lichess account must complete
the in-app link and team join before Phase 4 can be marked COMPLETE.

Checks this run: Phase 4 tests 26/26, all Lichess/online tests 88/88, TypeScript clean, ESLint 0
errors (45 pre-existing warnings), production build successful.

Phase 5 not started. No Swiss tournament created. No gameplay/Board API work.

## Phase 4 final verification attempt — 2026-09-20 01:13 UTC

Phase 4 remains **IMPLEMENTED, NOT COMPLETE**.

Live reads: Lichess team `chessmanagerin` now has two members (`msiva5717`,
`sivapullaiahmangali`), but `player_lichess_accounts` still holds only the organizer and
`lichess_team_memberships` is empty. The second Lichess account joined the team on Lichess
directly and is not linked to any ChessManager user, so the in-app enrollment path that records
membership never executed. Eligibility/READY could not be reached or verified.

Organizer `msiva5717` is unchanged. No duplicate identity or membership rows.

Checks this run: Phase 4 tests 26/26, all Lichess/online tests 88/88, TypeScript clean, ESLint 0
errors, production build successful.

Blocking requirement to mark COMPLETE: a second ChessManager user signs in, links the
`sivapullaiahmangali` Lichess account through the app, and performs the in-app team join.

## Phase 4 verification + defect fix — 2026-09-20 01:24 UTC

Phase 4 remains **IMPLEMENTED, NOT COMPLETE**.

Defect found and fixed: Lichess's `GET /api/team/of/{username}` now requires authorization, so the
reconciliation read failed silently and no membership row was ever written. Enrollment now uses
`isTeamMemberOnLichess`, which falls back to the public team roster
(`GET /api/team/{teamId}/users`) and distinguishes "not a member" from "could not check".

Live reads confirm `sivapullaiahmangali` is a member of `chessmanagerin`, but the account was
linked to the **organizer's** ChessManager profile, overwriting the `msiva5717` link, and
`lichess_team_memberships` is still empty. A separate test-player account must hold the link, and
the organizer's link must be restored, before the READY state can be verified.

Checks: Phase 4 tests 28/28, all Lichess/online tests 90/90, TypeScript clean, ESLint 0 errors,
production build successful.

## Phase 4 — COMPLETE — verified 2026-09-20 01:35 UTC

Real-world closure test passed with a separate ChessManager test player
(mangalisivapullaiah@gmail.com → Lichess `sivapullaiahmangali`) while the organizer's own
connection (msiva5717@gmail.com → `msiva5717`) was restored and left unchanged.

The player's pre-existing `chessmanagerin` membership (joined on Lichess at 01:08:54Z) was
recognised and recorded without any re-join, producing exactly one `lichess_team_memberships` row
with status `member` and a populated `last_verified_at`; eligibility resolves to READY and survives
refresh. No duplicate identity or membership rows.

Membership verification is now explicitly three-way: member → true, answered-but-absent → false,
neither endpoint answered → verification failed (nothing written, prior state preserved).

Checks: Phase 4 tests 28/28, tri-state tests 5/5, all Lichess/online tests 95/95, TypeScript clean,
ESLint 0 errors, production build successful.

Phase 5 not started. No Swiss tournament created. No gameplay implemented.

## Phase 5 — IMPLEMENTED, NOT COMPLETE — 2026-09-20

Online Tournament Lobby built: player lobby (connection → eligibility → permission → join →
Joined/Ready), organizer readiness panel, `OnlineTournamentProvider` boundary over the official
Arena and Swiss join/withdraw/status endpoints, idempotent join, and non-destructive
reconciliation. Details: `docs/CHESSMANAGER_PHASE_5_ONLINE_TOURNAMENT_LOBBY.md`.

Player permission is format aware: Arena asks only `tournament:write`; Swiss asks `team:write`
alongside it only when the player still needs team eligibility. Organizer and identity grants are
untouched.

Organizer counts are split into "Tournament registration" (real roster count) and "Online
participants (lobby)" (Lichess linked / eligible / joined), because roster entries are not linked
to login accounts. Lobby figures are never presented as whole-roster readiness.

Migration added: `db/migrations/20260880000000_online_tournament_participants.sql` — created, **not
yet applied** to production. Reads for player and organizer, writes service-role only.

Checks: Phase 5 tests 32/32, all Lichess/online tests 127/127, TypeScript clean, ESLint 0 errors,
production build successful, 14 known pre-existing failures unchanged.

Remaining to mark COMPLETE: apply the migration, then run the real-world test against the existing
Arena tournament `8u3UBR4d` only. Phase 6 not started. No gameplay implemented.

## Phase 5 — participant access model added — 2026-09-20

The cross-academy blocker from §13 of the Phase 5 doc is resolved in code. Tournament READ
authorization now has a participant branch: `public.tournament_participants` (explicit link,
`unique (tournament_id, profile_id)`, service-role writes only) and
`public.is_tournament_participant(uuid)`, added to `tournaments_select_auth` and
`can_read_tournament()`. `can_write_tournament()`, `is_org_member()`, orbiter access and every
write policy and operation permission are unchanged, so a participant can read the one tournament
they were linked to and their own lobby — and manage nothing.

Organizers grant/revoke through `participantAccess.functions.ts` under the existing
`players.*` permissions; players see "Tournaments I'm playing in" on `/tournaments`. Participants
receive a narrowed tournament projection (no registration code, player fields or venue address).

Migration added: `db/migrations/20260881000000_tournament_participants.sql` — created, **not yet
applied**.

Checks: 22/22 new security tests, 147/149 Lichess/online (2 known pre-existing failures),
TypeScript clean, ESLint 0 errors, production build successful.

Phase 5 stays IMPLEMENTED, NOT COMPLETE until the migrations are applied and the real-world join
test runs. No new Lichess tournament created. Phase 6 not started.

### Phase 5 — authorization-role separation bug (fixed)

Participants were shown the organizer's Lichess provisioning state because card visibility came
from a workspace-wide role flag and the provisioning reads were not gated on tournament management
rights. Fixed by deriving the role server-side (`can_write_tournament` via
`callerCanManageTournament`): provisioning read/create/unlink and online readiness are
organizer-only; participants keep only self-scoped participation (connect, permission, join,
withdraw) with participation wording and format-aware scopes (Arena: `tournament:write` only).
Regression tests: `tests/online/lichess-role-separation.test.ts`. Phase 5 still not complete;
Phase 6 not started.

## Phase 5 — participant access model applied and verified live — 2026-09-20

Both Phase 5 migrations (`20260880000000_online_tournament_participants.sql`,
`20260881000000_tournament_participants.sql`) are **applied** to the live project; the earlier "not
yet applied" notes above are superseded. `public.tournament_participants`,
`public.is_tournament_participant(uuid)` and the widened `tournaments_select_auth` /
`can_read_tournament()` read branch are all live, and the cross-academy test player holds one active
link to *Summer Open championship*.

Verified against the real database with real signed-in sessions — 11/11 checks: participant reads
only their permitted tournament; cannot read another private tournament, cannot manage it, cannot
read unrelated academy data; a second participant sees neither the link rows nor the lobby rows;
the tournament id alone grants nothing; signed-out, organizer, staff/orbiter and offline behaviour
are all unchanged. Full matrix in §16 of `docs/CHESSMANAGER_PHASE_5_ONLINE_TOURNAMENT_LOBBY.md`.

Checks: participant-access tests 22/22, Lichess/online 166/166, full suite 2824 passed with the 14
known pre-existing failures unchanged, TypeScript clean, ESLint 0 errors, production build
successful.

Phase 5 stays IMPLEMENTED, NOT COMPLETE only until the real player reaches `joined`. No new Lichess
tournament created. Phase 6 not started.

## Phase 5 — sequencing/deadlock fix: participation permission before the external tournament

Real-world verification hit a circular dependency: the lobby state machine answered `not_ready` the
moment no external Lichess tournament was linked, hiding the permission step behind the organizer's
provisioning — yet joining needs the player's `tournament:write` grant, which the organizer wanted
in place before creating the Arena.

Fixed in `resolveLobbyState` (`src/lib/online/participation.ts`): the player's own chain
(connected → eligible → play-authorized) is now evaluated before the external-tournament check, so a
participant with tournament access and a connected Lichess account can authorize participation at
any time; only the join step waits for the organizer. Copy updated accordingly and the lobby's
Permission row now renders its Authorize button without an external tournament
(`PERMISSION_SECTION`, `TOURNAMENT_SECTION_WAITING`).

Unchanged: Arena requests `tournament:write` only, the Swiss team grant stays separate, organizer
provisioning stays `can_write_tournament`-gated and invisible to participants, no tokens reach the
browser, the participant-access model is untouched and no migration was added.

Regression tests: `tests/online/online-lobby-permission-sequencing.test.ts`. Lichess/online 177/177,
full suite 2838 passed with the 14 known pre-existing failures, TypeScript clean, ESLint 0 errors,
production build successful.

Phase 5 stays IMPLEMENTED, NOT COMPLETE. No Lichess tournament created. Phase 6 not started.

## Phase 5 — FINAL REAL-WORLD VERIFICATION — COMPLETE — 2026-09-20 (UTC)

**Subjects.** ChessManager tournament *Summer Open championship*
`3cfa3daf-3e17-40b8-9e17-04182a448eeb`; Lichess Arena **`P4BQc5uz`** —
https://lichess.org/tournament/P4BQc5uz (3+2 blitz, 60 min, unrated); test player
mangalisivapullaiah@gmail.com (profile `5dc17b96-c8d1-4055-9ed1-1f744844939d`) / Lichess
`sivapullaiahmangali`. The brief's `P4BQc5Uz` is a transcription variant — the live id is
`P4BQc5uz` (404 vs 200 on the Lichess API); the stored rows hold the correct value.

**Browser test.** The player opened the cross-academy tournament, Lichess connected, eligibility
READY, permission ALLOWED, joined the Arena from the ChessManager lobby, reached **Joined**.

**Fresh reads.** `online_tournament_integrations`: exactly one non-detached row —
`external_tournament_id = 'P4BQc5uz'`, `external_tournament_type = 'arena'`, `status = 'linked'`
(the Phase 3 smoke-test row `8u3UBR4d` is `detached` and correctly excluded).
`online_tournament_participants`: exactly one row (`cb374726-7b9c-494d-822d-efba9262ccd9`) with
`state = 'joined'`, `external_tournament_id = 'P4BQc5uz'`, `external_format = 'arena'`,
`failure_reason = null`, `last_verified_at = 2026-09-20T05:33:46.001Z`. Player connection:
`connection_status = 'connected'`, `scopes = 'tournament:write'` (Arena-minimal, no `team:write`).

**Independent Lichess confirmation.** `GET /api/tournament/P4BQc5uz` → `nbPlayers = 1`, standings
contain `sivapullaiahmangali`; provider `getParticipantState` → `true`.

**Refresh persistence.** The real `getOnlineLobby` reconciliation path re-ran against live Lichess
and the live database: still `joined`, refreshed `last_verified_at`, still one row.

**Idempotency.** Repeating the join with the player's own token returned `{ ok: true }`, Lichess
stayed at `nbPlayers = 1` with no duplicate entry, and the participation table still held a single
row with the same primary key — guaranteed by `unique (tournament_id, profile_id)`, the
`onConflict` upsert, and the already-joined short-circuit in `joinOnlineTournament`.

**Readiness counts (lobby records).** registration 0, Lichess linked 1, eligible 1, joined 1 —
consistent with the documented limitation that readiness reflects lobby participants, not roster.

**Security.** Anonymous reads return zero rows for every private table and no private tournament;
the participant link widens READ only, has no write policy or `authenticated` write grant, and
never touches `can_write_tournament`; organizer provisioning/readiness remain organizer-gated.
Pinned by 22 + 17 passing access/role-separation tests. No code or migration changed.

**Checks.** Phase 5 focused tests pass; all Lichess/online tests **180/180**; TypeScript clean;
ESLint **0 errors** (45 known pre-existing warnings); production build successful.

**Limitations carried forward.** Readiness counts are lobby participants (roster rows are still not
linked to login accounts); reconciliation happens on lobby load (60 s window) and on action, never
by polling; an unreachable Lichess preserves the stored state; Arena verified end to end, Swiss
implemented and unit-tested but not real-world joined; no gameplay.

**Phase 5 is COMPLETE. Phase 6 is NEXT and has not been started.**

---

## Session record — Phase 6 POC implementation (continuation)

**Scope.** Continued the partially implemented Phase 6 from the existing code state. Phases 1–5
untouched. Phase 7 not started.

**Built the missing POC pieces.** The live game route
(`src/routes/_authenticated/tournaments_.$slug.game.tsx`), the game screen
(`src/components/online/LiveGamePanel.tsx`), the lobby → game entry point (shown only once
Lichess confirmed the join, and carrying no game id), and 31 focused Phase 6 tests
(`tests/online/live-game-poc.test.ts`) pinning scopes, official-endpoint-only access,
measured Board API compatibility, ND-JSON folding and reconnect idempotence, server-side
game authorization, and the no-polling / no-Realtime / no-token-in-browser rules.

**Time control.** The POC targets **Rapid 10+5**. The Phase 5 3+2 Blitz tournament is not
reused, because the documented Board API restricts Blitz.

**Checks.** Phase 6 tests 31/31; TypeScript clean; ESLint 0 errors (45 known pre-existing
warnings); production build successful. The 14 failures in the full suite are pre-existing and
in unrelated areas (branding, registration, dashboard, payment, tournament settings/delete UI).

**Still open.** The decisive proof — two real human accounts, both granting `board:play`, paired
in the same Lichess Rapid tournament, playing through ChessManager — has not been run; it needs
real people and cannot be produced from the codebase. Phase 6 is therefore **not COMPLETE**, and
it is **not BLOCKED**: nothing observed shows Lichess refusing Board API control of a tournament
game. **Phase 7 remains not started.**

---

## Session record — Phase 6 time control configuration (no tournament created)

**Scope.** Configuration fix only, ahead of the live Board API test. No architecture change, no
gameplay change, no Phase 7 work, and no Lichess tournament created.

**Change.** The Arena clock used by Lichess provisioning is no longer hard-coded. The former
`ARENA_DEFAULTS` `3+2` (and the Swiss `180/2`) are replaced by a stored per-tournament time
control in `online_tournament_integrations.metadata.time_control`, resolved through
`readStoredTimeControl` with `10+5 Rapid` as the default, and translated to the official Arena
parameters (`clockTime` minutes, `clockIncrement` seconds) by `arenaCreateInput`, or to Swiss
seconds by `swissClockFrom`. Selectable presets: `10+5` (Rapid, Phase 6 POC default), `15+10`
(Rapid), `25+0` (Classical), `30+20` (Classical) — all Board API compatible — plus `10+0`, which
the Lichess FAQ classifies as **Blitz** and which is therefore **NOT Board API compatible**; it
is kept only for future non-Board-API use, labelled "not Board API compatible" in the selector,
and rejected by `readStoredTimeControl` in favour of the 10+5 default on the create path. `3+2`
cannot be chosen or stored. `setOnlineTimeControl` persists the organizer's choice and refuses once the tournament
is `linked` or `linking`; it touches no token and calls no Lichess endpoint. The organizer card
shows `Time control  10+5 Rapid` before **Create on Lichess**.

**Supersedes** the note at line ~476 ("the verified test tournament is 3+2 Blitz"): 3+2 is now
unreachable through the product, and the Phase 6 proof will use **10+5 Rapid**.

**Safety.** Phase 3 idempotency intact; the stale external Arena remains detached; nothing
recreated. Offline tournaments unchanged; no new Lichess permissions requested.

**Checks.** Online + Lichess tests 228/228 (17 new focused tests); TypeScript clean; ESLint
0 errors (45 known pre-existing warnings); production build passes.

**Status.** Phase 6 remains IMPLEMENTED, AWAITING THE LIVE TWO-PLAYER VERIFICATION. Phase 7 not
started.

---

## Session record — Phase 6 time-control correction (no tournament created)

**Scope.** Correction/verification only. No gameplay change, no architecture change, no Lichess
tournament created, no two-player test started, no Phase 7 work.

**Correction.** An earlier revision described all five Arena presets as Board API playable. That
was wrong: the official Lichess FAQ (https://lichess.org/faq) classifies `10+0` as **Blitz**, and
the official eBoards/Board API documentation (https://lichess.org/page/eboards) restricts Board
API play to Rapid, Classical and Correspondence, with Blitz only for direct challenges, games vs
AI and bulk pairing. The corrected classification is now test-pinned:

| Preset  | Speed     | Board API compatible |
| ------- | --------- | -------------------- |
| `10+5`  | Rapid     | Yes — selected Phase 6 POC default |
| `10+0`  | Blitz     | **No** — future non-Board-API use only |
| `15+10` | Rapid     | Yes |
| `25+0`  | Classical | Yes |
| `30+20` | Classical | Yes |

`10+5` is the selected/default POC value and is labelled Rapid. The generic tournament
configuration keeps offering `10+0`, but the selector labels it "not Board API compatible" and
`readStoredTimeControl` can never carry it to the Board API create path — it falls back to
`10+5`. Choosing `10+5` does NOT in itself make tournament-created games Board API compatible;
that remains the core real-world Phase 6 proof.

**Checks.** `tests/online/time-control-config.test.ts` pins the per-preset classification and
the not-Board-API labelling; TypeScript, ESLint and the production build pass.

### Phase 6 — Arena timing validation (session record)

Lichess rejected a 10+5 Arena created with the previous 60-minute duration. The official Arena
API (https://lichess-org.github.io/api/) enforces:

```
3 <= (minutes * 60) / (96 * clockTime + 48 * clockIncrement + 15) <= 150
```

For 10+5 (estimated game = 1215 s): 60 minutes gives 2.96 and fails; 70 minutes gives 3.46 and
passes. The Phase 6 POC therefore runs **10+5 Rapid over 70 minutes** — derived by
`arenaMinutesFor()` (preferred duration raised to the next ten minutes above the Lichess
minimum of 61), not hard-coded at the call site. Server-side validation
(`describeArenaDurationProblem`) now runs before `POST /api/tournament`, so invalid
clock/duration combinations are rejected locally with a useful message.

Focused tests: `tests/online/arena-timing-validation.test.ts`. Online + Lichess 240/240;
TypeScript, ESLint and production build pass. No tournament was created, the Board API
implementation is unchanged, and Phase 7 has not started.

---

## Session record — Phase 6 final verification and closure

**Outcome A — Proven.** The live two-player Board API test succeeded on a real Lichess Arena
tournament game. **Phase 6 is COMPLETE. Phase 7 is NEXT and has not been started.**

- Lichess Arena tournament ID: `i3Lbp3AS`
- Time control: **10+5 Rapid**, 70-minute Arena (satisfies the documented Lichess timing ratio)
- Test players: `msiva5717`, `sivapullaiahmangali` (real human accounts)
- Board API scopes: `board:play` (with `tournament:write`; no team/challenge/bot/email scopes)
- Lichess game ID: not captured during the session — no ChessManager surface renders or links a
  game id; the server resolves it per player from `/api/account/playing`. Persisting the game id
  is a Phase 7 follow-up.

Live results: stream delivered position and clocks; moves accepted by Lichess in **both**
directions and propagated to the opponent without polling; clocks consistent with Lichess;
**draw offer** and **resign** both worked; refresh mid-game restored the live state with no
duplicated move.

Security/transport results (structural, test-pinned and re-verified): cross-player access
blocked, arbitrary game ids rejected before any provider call, OAuth tokens never leave the
server, no polling or Realtime transport, official Board API endpoints only.

**Checks.** Phase 6 focused tests 31/31; all Lichess/online tests 240/240; TypeScript clean;
ESLint 0 errors (45 known pre-existing warnings); production build successful. Pre-existing
failures elsewhere in the repository are unrelated and unchanged.

**Status after this session.** Phases 1–6 COMPLETE. Phase 7 NEXT — not started.

---

## Session record — Arena pairing/presence investigation (no code changed)

Players joined a 10+5 Arena through ChessManager and were listed on Lichess but not paired until
they opened the tournament on lichess.org and pressed Join there.

**Cause, from the official API reference and the official `lichess-org/lila` source.** Arena
pairing does not pair from the participant list. Once a second, `StartedOrganizer` asks the
tournament socket for its **waiting users** and pairs only that set. The waiting pool is normally
filled by the tournament page's WebSocket presence reports. `POST /api/tournament/{id}/join`
writes the participant record (same controller path as the web button) but does not create
presence — unless the documented **`pairMeAsap`** parameter is sent, which adds the player to the
same pool with no browser, for a short TTL (70 s in current source).

ChessManager's join currently sends no body, so `pairMeAsap` is never set — which explains the
observation exactly. The supported remedy is to send `pairMeAsap=true` and refresh it while the
player waits in the lobby; it was **not implemented in this pass**.

Swiss is unaffected: its rounds are paired server-side from the persisted player list, with no
waiting-room or presence concept.

Full write-up, including the ten precise answers and source references, is in
`CHESSMANAGER_PHASE_6_LIVE_GAME_POC.md`. No Lichess tournament was created, no application code was
changed, Phase 6 status is unchanged (COMPLETE), and Phase 7 has not started.

## Session record — Phase 6 Arena pairing presence fix (`pairMeAsap`) — 2026-09-20 (UTC)

Follow-up to the investigation recorded above ("Arena pairing/presence investigation"). Phase stays
**Phase 6**; Phase 7 not started.

**Originally observed delay.** Two players joined the same 10+5 Rapid Arena entirely through
ChessManager, appeared in the Lichess participant list, and were never paired. Pairing started only
after both opened lichess.org and pressed Join there.

**Cause.** An API join registers a participant but does not enter the Arena waiting pool; Lichess
derives that presence from the tournament page's socket.

**Official capability.** `POST /api/tournament/{id}/join` accepts `pairMeAsap=true`, which attempts
pairing without the tournament page. The intent expires after one minute, and calling join again
extends the waiting period. Arena only; Swiss unchanged; no `team:write` added.

**Renewal strategy.** No background-worker infrastructure was introduced. A single authenticated
server function (`renewArenaPairing`) makes every decision — participation, account, token,
tournament phase, game discovery — and the waiting screen simply asks for a tick on the cadence the
server returns. Interval 45 s (15 s margin inside the one-minute expiry, deliberately not 60 s). No
request is issued before the Arena starts. Renewal stops immediately on game found, withdrawal, no
confirmed participation, tournament finished or closed, non-Arena format, lost authorization, or
429. **Real limitation:** the intent is kept alive only while the waiting screen is open.

**Rate limiting.** The existing single serialized provider queue is reused (one request at a time,
one Lichess client). 429 now triggers a full-minute cooldown, and a per-player in-flight lock makes
concurrent duplicate renewals impossible.

**Implementation.** New `src/lib/online/pairing.ts`, `src/services/online/pairingRenewal.server.ts`,
`src/services/online/pairing.functions.ts`, `src/hooks/useArenaPairingRenewal.ts`; changed
`src/services/online/lichessOnlineProvider.server.ts` and
`src/components/online/LiveGamePanel.tsx`; new `tests/online/arena-pairing-presence.test.ts`.
No migration, no new environment variable.

**Security.** Account, external tournament id, format and token all resolve server-side from the
authenticated identity. No token in the browser, no browser-supplied game id trusted, RLS and
ownership/participant/organizer checks untouched.

**Verification.** Focused tests 17/17 passed. All `tests/online` 254/254 passed. TypeScript clean.
ESLint 0 errors (45 pre-existing warnings). Production build (`NITRO_PRESET=vercel`) succeeded.
Whole repo: 2 915 passed, 14 failed — all 14 pre-existing and unrelated (settings layout,
navigation, branding, enrollment rollback). No new failures.

**Real-world test — NOT PERFORMED.** The existing test Arena `i3Lbp3AS` has finished and is no
longer joinable; per instruction no new tournament was created. A fresh temporary Arena is required
to verify ChessManager-only joining and automatic pairing. Phase 6 status unchanged until then.

---

## Session record — Phase 6 stabilization and final verification (no tournament created)

**Scope.** Fixed the four problems real play exposed — move lag, silent stream disconnects, no
second Arena game after Game 1, and a Lichess-lookalike game UI — then ran final verification.
Phases 1–5 untouched. No Swiss redesign, no spectator/broadcast/analytics work, Phase 7 not started.

**Root causes.** Per-move ownership round-trip plus one global Lichess queue (lag); half-open
streams never error or end, and the hosting platform caps single-response lifetime (disconnects);
Arena `pairMeAsap` expires after one minute and renewal was bound to the first waiting screen only,
so it stopped forever once a game started (no Game 2); board/piece/clock presentation modelled on
Lichess instead of ChessManager tokens (UI).

**Implementation.** Per-token request queues and a 1.5 s ongoing-games cache
(`lichessBoardProvider.server.ts`); 5-minute ownership cache after Lichess confirmation
(`boardGame.server.ts`); 20 s stall watchdog, immediate-then-backoff reconnect and full-view
`gameFull` replacement (`useLiveGameStream.ts`, `lib/online/board.ts`); a 240 s bounded relay
lifetime that hands over cleanly and aborts upstream (`routes/api/board/stream.$gameId.ts`);
renewal restart on game finish via `restartKey` (`LiveGamePanel.tsx`, `useArenaPairingRenewal.ts`);
ChessManager-native board, pieces, clocks and move list. No migration, no new environment variable.

**Security.** Unchanged: identity-derived Lichess account, server-side token and tournament
resolution, no browser-supplied game id trusted, ownership caching requires the same Lichess
confirmation, RLS and role checks untouched.

**Verification.** Phase 6 focused tests 34 + 31 + 17 passed. `tests/online` + `tests/lichess`
**291/291 passed**. Whole repo **2 949 passed / 14 failed** of 2 963 — all 14 pre-existing and
unrelated (branding, dashboard, clubs rollback, payment inbox, registration, delete-ui, settings
layout). TypeScript clean. ESLint 0 errors (46 pre-existing warnings). Production build with the
project's Vercel configuration succeeded.

**Real-world test — NOT PERFORMED.** Current Arena unavailable; real-world Phase 6 verification
requires one fresh temporary Arena. No new Arena was created. Requirements A–D remain unverified;
Requirement E is verified in code and tests only.

**Status.** Phase 6 remains **OPEN — IMPLEMENTED, AWAITING LIVE TWO-PLAYER VERIFICATION.**
Phase 7 not started.

## Phase 6 correction — Arena pre-start join / participation (pre-start discrepancy)

**Observation.** ChessManager showed *Joined — waiting for tournament to start* for the "Summer Open
championship Arena" (Rapid 10+5, 70 min) while the Lichess tournament reported **JOIN / 0 players**.

**Root cause (proved, not guessed).** Participation is stored once per `(tournament_id, profile_id)`
and records `external_tournament_id` as an ordinary column. When the organizer re-provisioned, the
old Arena was detached and a new one linked, but the participation rows survived carrying the **old**
external id — and every reader compared only `state`, never the id. Live evidence: both participant
rows read `state = 'joined'` against the detached Arena `R1G5G4Rd` (`nbPlayers = 2`, finished, both
having joined through the API and never through the Lichess UI), while the linked Arena `sHUqenH4`
reported `nbPlayers = 0`. Lichess was correct; ChessManager was reading history. Reconciliation could
not repair it because before an Arena starts `GET /api/tournament/{id}/results` is legitimately empty,
so the per-player read is inconclusive and the stale row was preserved.

This is case **(B)** of the four candidates: the API join itself works (it worked for `R1G5G4Rd`), but
the "Joined" shown for the *current* Arena existed only in ChessManager's own state.

**Official API behaviour, before and after start.**
- `POST /api/tournament/{id}/join` registers the player before the Arena starts; `pairMeAsap=true` is
  accepted but only means something once the Arena is running (the pairing intent expires in 60 s).
- There is no documented per-player pre-start endpoint. `/results` is empty and standings do not
  exist yet, so the only pre-start corroboration is `nbPlayers` from `GET /api/tournament/{id}`.
- After the start, the same join call renews the pairing intent, which is what makes an API-only
  participant pairable without ever opening lichess.org.

**Fix (smallest documented change).**
- `src/lib/online/participation.ts` — `participationMatchesExternal`, `effectiveParticipantState`
  (a row from a detached external tournament reads as `not_joined`), `joinRegistered` (`nbPlayers`
  corroboration; `null` is never read as a negative), and the `WAITING_STAGES` vocabulary.
- `src/services/online/onlineLobby.functions.ts` — participation scoped to the linked external
  tournament in the lobby read, the join, the withdrawal and the organizer readiness count; when the
  per-player read is inconclusive the tournament status is re-read and corroborated with `nbPlayers`.
- `src/services/online/boardGame.server.ts` — the game gate matches on `external_tournament_id`, so a
  detached-Arena row can never authorize a stream.
- `src/services/online/pairing.functions.ts` — renewal stops with `not_joined` for a row that belongs
  to another external tournament.
- `src/services/online/joinDiagnostics.server.ts` — development-only diagnostics (external id, format,
  phase, player count, conclusion). Server-only; never a credential, header or raw provider body.
- `src/components/online/OnlineTournamentLobby.tsx` — explicit waiting stages: *Joined — tournament
  not started*, *Joined — waiting for opponent*, *Game found*, *Game in progress*. The game link stays
  gated on a server-discovered game.

Unchanged by design: `pairMeAsap=true` for Arena, no `team:write` for Arena, Swiss untouched, one
serialized Lichess request at a time with the full-minute 429 cooldown, no scraping or automation, and
the Phase 6 next-game lifecycle.

**Verification.** New focused suite `tests/online/arena-pre-start-participation.test.ts`: 17 passed.
All Lichess/online tests: 308 passed, 0 failed (16 files). Whole repo: 2 980 tests — 2 966 passed,
14 failed, all 14 pre-existing and unrelated (branding 3, dashboard 1, clubs rollback 1, payment inbox
1, registration 5, delete-ui 1, settings layout 2). TypeScript clean. ESLint 0 errors, 46 pre-existing
warnings. Production build with the Vercel preset: succeeded.

**Real-world test: not performed.** The linked Arena `sHUqenH4` is live (started 2026-09-20T14:24:30Z,
`nbPlayers = 0`), so the two-player run is possible, but it requires the two test players to sign in
and press Join in ChessManager; it cannot be driven from the server without their sessions. Because of
the fix, both players now correctly read as *not joined* for this Arena and a fresh join will register
them on it. **Phase 6 remains OPEN** until that live run proves: join from ChessManager only, pairing
without the Lichess UI, a complete Game 1, and an automatic Game 2.

**Remaining limitations.** No documented per-player pre-start check exists, so a pre-start join is
corroborated only by the tournament-wide player count. Pairing renewal exists only while the waiting
screen is open. Board API behaviour for tournament games is still only fully provable in live play.

### Phase 6 latency decision (ADR-style note)

The live-game transport stays the official Lichess Board API ND-JSON stream. A measured audit showed
the dominant move latency was ChessManager's own sequential authorization round trips (~300 ms)
rather than Lichess (~100 ms) or the stream; those reads are now batched and briefly cached.
Supabase Broadcast was evaluated and rejected for chess moves: it adds a hop without addressing the
measured bottleneck, and Supabase must not become a competing authoritative chess server. Full
report in `CHESSMANAGER_PHASE_6_LIVE_GAME_POC.md`.
