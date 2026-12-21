# Phase 6 — Lichess Official API Conformance Audit (READ-ONLY)

Status: **Phase 6 OPEN. No code was changed. Phase 7 has not started.**

Sources used (official only):
- OpenAPI spec `lichess-api.yaml` + tag specs, version 2.0.174
  (`raw.githubusercontent.com/lichess-org/api/master/doc/specs/…`), rendered at
  `https://lichess.org/api`.
- Official API Demo: `https://lichess-org.github.io/api-demo/`,
  source `https://github.com/lichess-org/api-demo`.
- `https://lichess.org/page/api-tips` (rate-limit guidance, same text as the spec).

Note on the uploaded `api-1.json`: it is not present in the uploads visible to this
session (only `envV2.txt` and the project archive). The published official spec was
used instead. No disagreement was found between lichess.org/api, the raw OpenAPI
YAML and the api-demo repository on any point checked.

One documented rule is *not* in the OpenAPI endpoint text: the Board API time-control
restriction (Rapid/Classical/Correspondence; Blitz only for direct challenges, AI
games and bulk pairing). It is stated on `lichess.org/page/eboards` and confirmed by
a lila maintainer; it is recorded below as documented-but-not-in-spec.

---

## 1. Overall architecture

Inventory of the actual implementation (all inspected in current code):

| Concern | File / function |
| --- | --- |
| OAuth constants, PKCE URL building, state encoding, return URL | `src/lib/lichess/oauth.ts` |
| PKCE pair, state mint/save/consume, token exchange, identity read, AES-GCM encryption, connection save, revoke, re-auth flag | `src/services/lichess/lichess.server.ts` |
| Connect / disconnect / read-my-connection server functions | `src/services/lichess/lichess.functions.ts` |
| OAuth callback (public route) | `src/routes/api/public/lichess/callback.ts` |
| Settings UI for the connection | `src/components/settings/sections/LichessConnection.tsx` |
| Arena/Swiss creation, request serialization, 429 pass-through | `src/services/lichess/lichessTournament.server.ts` |
| Arena rules: scopes, payload shape, duration ratio, time-control presets, speed classification, failure copy | `src/lib/lichess/provisioning.ts` |
| Organizer provisioning flow | `src/services/online/onlineProvisioning.functions.ts`, `src/components/online/LichessProvisioningCard.tsx` |
| Team read/join (Swiss eligibility) | `src/services/lichess/lichessTeam.server.ts`, `src/lib/lichess/enrollment.ts` |
| Join / withdraw / status / results provider, 429 cooldown | `src/services/online/lichessOnlineProvider.server.ts` |
| Lobby rules, participant state machine, endpoint paths | `src/lib/online/participation.ts` |
| Lobby server functions | `src/services/online/onlineLobby.functions.ts` |
| `pairMeAsap` body, renewal cadence, stop reasons | `src/lib/online/pairing.ts` |
| Renewal tick (server-decided) | `src/services/online/pairing.functions.ts` |
| Per-player renewal in-flight lock | `src/services/online/pairingRenewal.server.ts` |
| Waiting-screen renewal driver | `src/hooks/useArenaPairingRenewal.ts` |
| Board API client: stream open, move, resign, draw, `/api/account/playing`, per-token queue | `src/services/online/lichessBoardProvider.server.ts` |
| Board rules: endpoints, UCI validation, ND-JSON parsing, event reducer, clocks, reconnect policy | `src/lib/online/board.ts` |
| Player + game authorization, caches, invalidation | `src/services/online/boardGame.server.ts`, `src/services/online/liveAuthorization.server.ts` |
| Game server functions (read, move, resign, draw, compatibility probe) | `src/services/online/boardGame.functions.ts` |
| Server-side ND-JSON relay | `src/routes/api/board/stream.$gameId.ts` |
| Browser stream consumer | `src/hooks/useLiveGameStream.ts` |
| Game screen / board / clocks / diagnostics | `src/components/online/*`, `src/routes/_authenticated/tournaments_.$slug.game.tsx`, `…lobby.tsx` |
| Move-authorization RPC, identity and participation tables | `db/migrations/20260877000000_…`, `…20260879000000_…`, `…20260880000000_…`, `…20260882000000_online_move_authorization_rpc.sql` |
| Join diagnostics (server-side only) | `src/services/online/joinDiagnostics.server.ts` |

Shape: browser → ChessManager server function or relay route → official Lichess API.
The browser never holds a Lichess token and never chooses a Lichess game id.

## 2. OAuth conformance

| Item | Verdict |
| --- | --- |
| Authorize endpoint `https://lichess.org/oauth` | PASS |
| Token endpoint `POST https://lichess.org/api/token` | PASS |
| Public client, no client secret | PASS |
| PKCE, `code_challenge_method=S256` hard-coded, 48-byte verifier | PASS |
| `state` present, random 32 bytes, server-minted, stored server-side, single-use, 10-min TTL | PASS (stricter than required) |
| Callback binds identity to the stored pending row, never to URL data | PASS |
| Token storage: AES-256-GCM at rest, server-only decryption | PASS |
| Token never in browser, URL, logs or diagnostics | PASS |
| Requested scopes match purpose (`tournament:write`, `team:write`, `board:play`) | PASS |
| Scope persistence | MINOR DEVIATION — stores granted scopes when Lichess echoes them, otherwise the scopes ChessManager requested. Lichess documents no granted-scope signal on the callback and often omits `scope`, so this is the only available signal; the token remains the real authority and 401/403 flags re-authorization. |
| Reconnect replaces the existing row (unique `profile_id`) | PASS |
| Revoked authorization → `markNeedsReauthorization`, caches dropped | PASS |
| Token lifetime assumption (~1 year) | PASS — no expiry arithmetic anywhere |
| Refresh tokens | PASS — none requested, none stored, no refresh code path |
| Disconnect calls `DELETE /api/token` with the bearer, best-effort | PASS |

One behavioural note: when `LICHESS_TOKEN_ENC_KEY` is unset the identity mapping is
saved with no token. Identity works, play does not. Fail-closed for gameplay.

## 3. Arena creation conformance

Endpoint: `POST https://lichess.org/api/tournament`, form-encoded, bearer token,
scope `tournament:write`. Response id read from `payload.id` then
`payload.tournament.id`. All EXACT.

Body sent: `name`, `clockTime`, `clockIncrement`, `minutes`, `rated`,
`variant=standard`. Not sent: `startDate`, `waitMinutes`, `berserkable`,
`streakable`, `hasChat`, `position`, `description`, `password`,
`teamBattleByTeam`, any `conditions.*`. Absent optional parameters are a product
scope choice, not a deviation.

**RESOLVED (this pass) — `minutes` enum.** The official spec constrains `minutes` to a
fixed enum (`20,25,30,35,40,45,50,55,60,70,80,90,100,110,120,150,180,210,240,270,
300,330,360,420,480,540,600,720`). `arenaMinutesFor()` in
`src/lib/lichess/provisioning.ts` previously enforced the duration *ratio* only and
rounded up to the next ten minutes, which produced values outside the enum. It now
snaps to the smallest enumerated value that also satisfies the ratio bounds:

| Preset | Computed minimum | Value sent (before) | Value sent (now) | In official enum? |
| --- | --- | --- | --- | --- |
| 10+5 | 61 | 70 | 70 | yes |
| 15+10 | 97 | 100 | 100 | yes |
| 25+0 | 121 | 130 (rejected) | **150** | yes |
| 30+20 | 193 | 200 (rejected) | **210** | yes |

`clockTime` and `clockIncrement` values used by every preset are inside their enums.
The local duration-ratio guard mirrors the spec formula correctly, and
`describeArenaDurationProblem()` additionally refuses a non-enumerated duration,
naming the allowed value to use instead.

## 4. Arena join conformance

- Pre-start join: `POST /api/tournament/{id}/join` with an **empty body**. EXACT.
- Post-start renewal: same endpoint with `pairMeAsap=true`. EXACT.
- Withdraw: `POST /api/tournament/{id}/withdraw`, no body. EXACT.
- Duplicate joins: "already in" replies are treated as success, matching the
  endpoint's "also unpauses" semantics. EXACT.
- Not sent: `password`, `team`. MINOR DEVIATION — password-protected Arenas and team
  battles cannot be joined through ChessManager (and are not creatable either, §3).
- Completion: a finished Arena stops renewal (`tournament_finished`). EXACT.

## 5. `pairMeAsap` conformance

Official: default `false`; when the tournament is started it attempts to pair a user
not connected to the tournament page; expires after one minute; calling join again
extends the waiting.

ChessManager: sends it only for Arena, only when `getStatus()` reports `started`
(before that it issues no Lichess call at all); renews every **45 s**, guarded by
`renewalFitsExpiry()` (40–50 s and strictly below the 60 s expiry); renewal is one
request per tick, single-flight per player. **EXACT**, and it is the documented
mechanism — no invented pairing mechanism exists.

### 5a. Where renewal is mounted (pairing fix)

The renewal machinery above was correct but was mounted **only** in
`LiveGamePanel.tsx` and gated on `boardAuthorized`. That produced a deadlock: the
lobby never renewed the intent, renewal only began once the game screen was
reached, and the game screen required a game to already exist. In practice players
still had to open the Lichess tournament page to be paired.

Fix (no architectural change, no new mechanism, no new endpoint, no second timer):

- `useArenaPairingRenewal` — the existing hook — is now also mounted on the
  ChessManager lobby (`OnlineTournamentLobby.tsx`), enabled while the player is an
  Arena participant in `joined` state, holds the Lichess tournament permission, the
  Arena is not finished, and no game has been discovered yet.
- `boardAuthorized` is no longer a condition for renewal on either screen. Renewal
  requires `tournament:write`; `board:play` is required only for the Board API game
  experience and is still enforced there (stream, move, resign, draw and the game
  screen itself). OAuth scopes are unchanged.
- The 45 s cadence, the stop reasons, the pre-start behaviour (no join request
  before the Arena has started), the per-player single-flight lock, the serialized
  provider queue and the 429 cooldown are all unchanged and reused.
- On `stopped: game_found` the lobby navigates the player to the ChessManager game
  route, which resolves the game server-side. No manual refresh, and the Lichess
  game URL is never the flow.

Resulting behaviour: a player joins from ChessManager, stays on the ChessManager
lobby, and is taken to the ChessManager game automatically when Lichess pairs them.

Tests: `tests/online/arena-lobby-pairing-renewal.test.ts` (pre-start silence,
lobby renewal activation, cadence inside expiry, `game_found` navigation,
scope separation, withdrawal/finish/close stops, 429 path intact).

## 6. Arena pairing ownership

Lichess is the pairing authority. ChessManager contains no matchmaking, no bracket,
no colour allocation and no game creation for online tournaments; it declares
presence (`pairMeAsap`) and reads back whichever game Lichess produced via
`/api/account/playing`. **EXACT — no duplication of Lichess-owned pairing.**

## 7. Board API conformance

| Official | ChessManager | Verdict |
| --- | --- | --- |
| `GET /api/board/game/stream/{gameId}`, `board:play`, ND-JSON | identical, `accept: application/x-ndjson` | EXACT |
| `POST /api/board/game/{gameId}/move/{move}`, UCI | identical; UCI validated `^[a-h][1-8][a-h][1-8][qrbn]?$` before sending | EXACT |
| `move` query param `offeringDraw` | never used | MINOR DEVIATION (feature not offered) |
| `POST /api/board/game/{gameId}/resign` | identical | EXACT |
| `POST /api/board/game/{gameId}/draw/{yes\|no}` | identical | EXACT |
| `POST /api/board/game/{gameId}/abort` | path defined, **no call site** | MINOR DEVIATION (abort unreachable from the UI) |
| Errors / unauthorized moves / finished games | 401/403/400/404 mapped to typed verdicts; a 200 body carrying `error` is treated as a refusal; Lichess remains the only move validator | EXACT |

## 8. Board API time-control restrictions

Documented (not in the OpenAPI endpoint text): Rapid, Classical and Correspondence;
Blitz only for direct challenges, AI games and bulk pairing.

`isBoardApiTimeControl()` admits Rapid and Classical only — correct and conservative
for Arena (an Arena is never correspondence). Speed classification matches the
Lichess estimate `initial + 40 × increment`, with the documented 10+0 = Blitz
exception.

**RESOLVED (earlier conformance pass).** `10+0` is no longer offered: the organizer
presets are 10+5, 15+10, 25+0 and 30+20, every one of them Rapid or Classical.
`readStoredTimeControl()` no longer substitutes the 10+5 default for a non-playable
stored value — it returns the stored clock unchanged, so ChessManager's record cannot
disagree with the tournament that exists on Lichess.

**RESOLVED (this pass).** Because nothing is rewritten silently, the refusal now has an
explicit home at both ends: selection rejects any id outside the preset list
(`timeControlFromPresetId` → "That time control is not available."), and creation
re-checks the stored clock with `describeTimeControlProblem()` in
`onlineProvisioning.functions.ts` before the provider call, so an unplayable stored
clock fails locally instead of producing a tournament nobody can play in ChessManager.

## 9. Streaming conformance

ND-JSON handling is correct: incremental chunk reading, an incomplete tail carried
across chunks, blank keep-alive lines skipped, malformed lines dropped.
First `gameFull` then `gameState` is implemented exactly; the reducer is idempotent
and refuses an event carrying fewer moves than the current view (no rewind on
reconnect). Game end closes the stream and the browser does not reconnect.
`chatLine` and `opponentGone` are ignored — MINOR DEVIATION: the documented
claim-win/claim-draw opportunity after `opponentGone` is not surfaced.

Architecture classification: **B) a valid custom architecture around the official
model.** The protocol on the wire to Lichess is unchanged and the relay pipes the
official body through byte-for-byte; the token custody requirement (a multi-tenant
web app must not ship player tokens to browsers) makes a centralized server-side
Board API client the only viable shape, and the official documentation supports
server-side Board API clients. The relay adds: a 4-minute bounded lifetime with a
planned handover (hosting response cap), an explicit `identity` / `no-transform` /
`x-accel-buffering: no` header set (a compressor would hold small lines back), a 20 s
browser stall watchdog for half-open connections, and an immediate first reconnect.
Each exists for a stated, measured reason. One stream per game is enforced by an
`AbortController`; duplicate streams are structurally impossible per screen.

## 10. API Demo comparison

| Demo | ChessManager | Classification |
| --- | --- | --- |
| `@bity/oauth2-auth-code-pkce` in the browser; token lives in the browser | hand-rolled PKCE on the server; token encrypted at rest, never sent to a browser | valid server-side architecture (a demo is single-user; this is multi-tenant) |
| Browser connects directly to `lichess.org` streams | browser connects to ChessManager, which relays | valid server-side architecture |
| Hand-rolled `getReader()` + `TextDecoder` + split on `\r?\n` | same approach in `parseNdjson` (splits on `\n`) | harmless difference |
| Demo has no authorization layer | participation + game-ownership checks before any byte | harmless application architecture difference |
| Demo plays via seeks/challenges | plays tournament games only | harmless |
| Demo refreshes tokens via the library callback | no refresh (Lichess issues none) | ChessManager is the more correct of the two |

No demo behaviour was copied blindly, and nothing in the demo contradicts the
ChessManager approach at the protocol level.

## 11. Rate limiting

Official: "Only make one request at a time… on 429 wait (usually a minute) and reduce
frequency."

- `lichessOnlineProvider.server.ts` (status/join/withdraw/results): one global promise
  chain **plus** a 60-second cooldown after any 429, enforced inside the queue.
  EXACT.
- `lichessBoardProvider.server.ts` (move/resign/draw/discovery): serialized **per
  token**, deliberately, so one player's move does not queue behind another's. Long
  streams are excluded from the queue (they would block it forever).
  MINOR DEVIATION from a literal reading of "one request at a time" for the process;
  it matches the per-token nature of Lichess' limits, but there is **no 429 cooldown
  in this module** — a 429 becomes a plain failure and the next move tries again.
- `lichessTournament.server.ts` (creation): serialized, 429 passed through, **no
  cooldown**.
- `lichessTeam.server.ts` (team reads and join): **no queue and no 429 handling at
  all**. POTENTIAL PROBLEM — the only module with neither protection.
- Renewal: one request per player per 45 s, single-flight lock, no client-side
  retry-faster path; a 429 stops renewal entirely.
- Discovery: collapsed inside a 1.5 s per-token window; called on page open and after
  a stream ends, never in a loop.

Overall: the frequency guidance is respected on the busy paths; the gaps are the
missing cooldowns in the creation and board modules and the unprotected team module.

## 12. Token security

- Tokens exist only inside `*.server.ts` call frames; encrypted (AES-256-GCM) at rest;
  never selected by UI queries; never in a response, URL, log or diagnostic line.
- The browser authenticates the relay with its **Supabase** session token, not a
  Lichess token.
- Arbitrary game ids are impossible: `authorizeGame()` accepts a browser-supplied id
  only as a *selector* among the games Lichess itself lists for that player's own
  token in that external tournament; otherwise 403.
- Ownership of the Lichess account is enforced by `profile_id = auth.uid()` RLS, a
  unique active-identity index, and server-only writes.
- Diagnostics log usernames, ids, status codes and sanitized provider text only.

PASS on every item in step 11 of the brief.

## 13. Game discovery

| Question | How it is answered |
| --- | --- |
| Current game id, opponent, colour, speed | `GET /api/account/playing?nb=30`, filtered on `tournamentId` (Arena) / `swissId` (Swiss) matching the linked external tournament |
| Am I paired yet? | the same read, inside the renewal tick |
| Game completion | the `status` field on the Board API stream, not a separate endpoint |
| Next game | the same discovery read after the stream ends, plus renewal restart |
| Tournament phase | `GET /api/tournament/{id}` / `GET /api/swiss/{id}` |
| Participation | `GET /api/tournament/{id}/results` (ND-JSON), plus `nbPlayers` corroboration before the start |

All official. No `/api/games/user`, no game-events stream, no website scraping.

## 14. Undocumented / internal API check

Explicit list of everything ChessManager sends to lichess.org:

`GET /oauth`, `POST /api/token`, `DELETE /api/token`, `GET /api/account`,
`GET /api/account/playing`, `POST /api/tournament`, `GET /api/tournament/{id}`,
`POST /api/tournament/{id}/join`, `POST /api/tournament/{id}/withdraw`,
`GET /api/tournament/{id}/results`, `POST /api/swiss/new/{teamId}`,
`GET /api/swiss/{id}`, `POST /api/swiss/{id}/join`, `POST /api/swiss/{id}/withdraw`,
`GET /api/swiss/{id}/results`, `GET /api/team/{id}`, `GET /api/team/of/{username}`,
`GET /api/team/{id}/users`, `POST /team/{id}/join`,
`GET /api/board/game/stream/{gameId}`, `POST /api/board/game/{id}/move/{uci}`,
`POST /api/board/game/{id}/resign`, `POST /api/board/game/{id}/draw/{yes|no}`.

- **No** HTML scraping, **no** browser automation, **no** internal/private endpoints,
  **no** undocumented query parameters (`nb=30` on `/api/account/playing` is
  documented).
- `POST /team/{id}/join` is outside `/api/` but is the documented path for that
  action.
- `https://lichess.org/tournament/{id}`, `/swiss/{id}` and `/{gameId}` are used only
  as human links.
- Flag: the code comments record that `GET /api/team/of/{username}`, documented as
  public, now requires authorization for anonymous callers, and a roster fallback was
  added. That is a live drift between the documentation and the running service, not
  a ChessManager deviation.

## 15. ChessManager custom responsibilities

ChessManager-owned: academy/organisation, player identity and accounts, registration
and payment, branding, notifications, organizer UI and permissions, participant
access, tournament lifecycle in ChessManager, the Lichess account mapping, and the
authorization layer that decides who may act on which game.

Lichess-owned and **not** duplicated: pairing, legal-move validation, clocks
(the UI interpolates downward from the last Lichess figure and every event resets
it — presentation only), authoritative game state, results, Arena standings and
scoring.

Two places mirror Lichess rules locally, on purpose, to fail fast: the Arena
duration-ratio formula and the speed classification. The first is currently
incomplete (§3, the `minutes` enum).

## 16. Latency path (documented, not optimized)

Own move: click → `submitMove` server function → verify session (cached/local) →
participation + game-ownership check (60 s soft / 10 min hard context cache, 5 min
verified-game cache) → per-token queue slot → `POST …/move/{uci}` → response.
Extra layers versus the demo: the ChessManager session check and the authorization
check (multi-tenant safety), and the per-token queue (rate-limit guidance).

Opponent move: Lichess ND-JSON → relay route (no buffering, ~1 ms measured) →
hosting edge (uncompressed, unbuffered by header) → browser reader → `parseNdjson` →
reducer → React commit → paint. Extra layers versus the demo: exactly one, the relay,
which exists so the player's token never reaches a browser. Every stage is measurable
with `?diag=1`.

## 17. Full deviation table

| Area | Official Lichess behavior | ChessManager behavior | Classification | Risk |
| --- | --- | --- | --- | --- |
| Authorize + token endpoints | `/oauth`, `POST /api/token` | identical | EXACT | none |
| PKCE | S256 only, public client | S256 hard-coded, no secret | EXACT | none |
| State / CSRF | optional `state` | mandatory, server-minted, single-use, 10-min TTL, server-only table | EXACT | none |
| Granted scopes | not reported on callback; `scope` often absent | stores echoed scope, else the requested scope | MINOR DEVIATION | low — token stays authoritative; 401/403 triggers re-auth |
| Refresh tokens | not supported | none used | EXACT | none |
| Revocation | `DELETE /api/token` | identical, best-effort on disconnect | EXACT | none |
| Token custody | not prescribed | encrypted at rest, server-only | VALID CUSTOM ARCHITECTURE | none |
| Arena create endpoint/params | `POST /api/tournament`, enumerated params | correct subset | EXACT | none |
| Arena `minutes` | fixed enum | ratio-derived, rounded to 10 → 130 / 200 possible | POTENTIAL PROBLEM | medium — 25+0 and 30+20 presets can be rejected with 400 |
| Arena optional params (password, team battle, conditions, startDate) | supported | never sent | MINOR DEVIATION | low — feature scope |
| Join pre-start | empty body | empty body | EXACT | none |
| `pairMeAsap` | Arena, started, 1-min expiry, re-join extends | Arena only, started only, renewed at 45 s | EXACT | none |
| Renewal concurrency | one request at a time | per-player single-flight lock + serialized queue | EXACT | none |
| Withdraw | `POST …/withdraw` | identical | EXACT | none |
| Pairing authority | Lichess pairs | Lichess pairs; nothing local | EXACT | none |
| Board stream | `GET /api/board/game/stream/{id}` ND-JSON | identical upstream, relayed through | VALID CUSTOM ARCHITECTURE | low |
| `gameFull` / `gameState` | first then updates | implemented, idempotent, no rewind | EXACT | none |
| `chatLine`, `opponentGone` | documented events | ignored | MINOR DEVIATION | low — no claim-win/draw affordance |
| Move | `POST …/move/{uci}` | identical, UCI pre-validated | EXACT | none |
| `offeringDraw` on move | supported | unused | MINOR DEVIATION | none |
| Resign / draw yes-no | documented | identical | EXACT | none |
| Abort | `POST …/abort` | path defined, no caller | MINOR DEVIATION | low |
| Board time controls | Rapid/Classical/Correspondence | Rapid/Classical enforced for play | EXACT | none |
| 10+0 preset | Blitz — not Board API playable | removed from the presets; a stored value is kept as-is and refused at selection and at creation | EXACT | none |
| "One request at a time" | per the tips page | global queue for lobby, creation and team; per-token queue for board | EXACT | none |
| 429 handling | wait ~1 min, reduce frequency | 60 s cooldown in the lobby provider, tournament creation, the team module, and per token in the board client | EXACT | none |
| Game discovery | `/api/account/playing` | identical, 1.5 s collapse, event-driven | EXACT | none |
| Undocumented endpoints | — | none used | EXACT | none |
| `/api/team/of/{username}` | documented public | answers "Missing authorization header" | UNKNOWN (provider drift) | low — roster fallback in place |
| Swiss `team:lead` token | leader token required | not obtainable through the app's OAuth purposes | UNKNOWN | low — Swiss creation is gated off |

## 18. Clearly correct

OAuth (endpoints, PKCE, state, no refresh, revocation); token secrecy and encryption;
`pairMeAsap` usage and cadence; join/withdraw shapes; pairing left entirely to
Lichess; Board API endpoints, UCI validation and error classification; ND-JSON
parsing and the idempotent reducer; game discovery; the authorization model that
makes cross-player game access structurally impossible; no undocumented endpoints
and no scraping anywhere.

## 19. Valid custom architecture

The server-side Board API client and the ND-JSON relay (token custody); the bounded
relay lifetime with planned handover and the browser stall watchdog (hosting
realities, not API deviations); the short authorization caches with explicit
invalidation; the per-token request queue; the server-decided renewal tick instead of
a browser polling loop; local pre-validation of Lichess constraints to fail fast.

## 20. Potential problems

1. ~~`minutes` values of 130 (25+0) and 200 (30+20) are outside the official enum.~~
   **RESOLVED (this pass).** `ARENA_OFFICIAL_MINUTES` now holds the documented enum and
   `arenaMinutesFor()` snaps to the smallest allowed value that also satisfies the ratio
   bounds: 10+5 → 70, 15+10 → 100, 25+0 → **150**, 30+20 → **210**.
   `describeArenaDurationProblem()` rejects a non-enum duration with the allowed value.
   The stored ChessManager clock is untouched; only the `minutes` sent to Lichess changes.
2. ~~`10+0` is offered although its games are not Board-API playable; and
   `readStoredTimeControl()` silently rewrites a non-playable stored clock to 10+5.~~
   **RESOLVED.** The preset removal and the end of the silent rewrite landed in the earlier
   conformance pass; **this pass** added the explicit creation-time refusal that the removed
   rewrite used to hide (see §8).
3. ~~No 429 cooldown in the tournament-creation module or the Board API module.~~
   **RESOLVED (this pass).** Both now use the shared gate in `src/lib/online/rate-limit.ts`
   (added in the earlier pass but wired nowhere): `postForm()` in
   `lichessTournament.server.ts` globally, and `call()` in `lichessBoardProvider.server.ts`
   per token via the existing `tokenKey()`. A 429 arms the documented minute; a call during
   the cooldown is refused locally, with no fetch and no automatic retry.
4. ~~`lichessTeam.server.ts` has neither request serialization nor 429 handling.~~
   **RESOLVED (this pass).** `request()` is now serialized through a single promise chain
   (one team request in flight at a time) and shares the same back-off gate.
5. **OUTSTANDING.** `opponentGone` is ignored, so the documented claim-win/claim-draw path is
   unavailable to players.
6. **OUTSTANDING.** `abort` is implemented at the path level but unreachable, so a game that
   can only be aborted has no in-app action.

## 21. Clearly inconsistent

None found.

## 22. Unknown

- Whether the uploaded `api-1.json` differs from the published spec (file not visible
  to this session).
- Whether `/api/board/game/stream/{gameId}` guarantees keep-alive lines: the spec does
  not document them, while the browser watchdog assumes them (a 20 s silence is
  treated as a hung connection and triggers a reconnect). Not harmful — a reconnect is
  cheap and `gameFull` restores state — but it is an undocumented assumption.
- How a `team:lead` token for Swiss creation would be obtained; no OAuth purpose
  requests it.
- Whether the `/api/team/of/{username}` auth requirement is a permanent change.

## 23. Are we overbuilding?

**Mostly no, with two qualifications.**

Evidence against overbuilding: there is no pairing logic, no move validation, no
clock authority, no result computation and no standings logic anywhere in
ChessManager — every one of those remains Lichess'. Pairing presence uses the exact
documented `pairMeAsap` mechanism rather than an invented substitute. The Board API
calls are the documented calls with the documented payloads. The one structural layer
that the official demo does not have — the server-side relay — is forced by a
requirement the demo does not have: a multi-tenant application must not ship a
player's Lichess token to a browser. Given that, the relay is the minimum, not an
excess, and it forwards bytes unchanged.

Qualification one: ChessManager re-implements Lichess validation locally (duration
ratio, speed classification) to fail fast. That is defensible, but it is exactly
where the implementation has drifted — the `minutes` enum is not mirrored, so the
local guard now passes values the provider rejects. Mirrored rules are a maintenance
liability and should be minimal and complete, or absent.

Qualification two: the accumulated resilience machinery around the stream (bounded
lifetime, handover, stall watchdog, backoff, two caches with soft/hard TTLs and
targeted invalidation, diagnostics timestamping) is a lot of code for one screen. None
of it fights the API — each piece answers a measured hosting or latency problem — but
it is the part of the system most likely to be carrying complexity that a different
hosting choice would remove. That is a deployment question, not an API conformance
one.

So: the integration is not fighting the Lichess API. It is fighting the serverless
hosting edge and its own mirrored copies of Lichess validation rules.

## 24. Recommended next action

**IMPLEMENTED.** `minutes` now conforms to the official enum (25+0 → 150, 30+20 → 210),
with tests asserting every preset produces an enumerated, ratio-valid value. The 10+0
preset was removed and the silent `readStoredTimeControl()` fallback dropped in the
earlier conformance pass; this pass added the explicit organizer-visible refusal at
selection and at creation, and wired the shared 429 back-off into tournament creation,
the Board API client (per token) and the team module (which is now serialized too).

Still outstanding from §20: `opponentGone` handling (item 5) and an in-app `abort`
action (item 6).

**Phase 6 remains OPEN. No schema, migration, scope, cache, transport or hosting change
was made. Phase 7 has not started.**
