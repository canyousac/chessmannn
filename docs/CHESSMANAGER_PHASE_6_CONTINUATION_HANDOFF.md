# ChessManager.in — Phase 6 Continuation Handoff (Live Game POC)

**Status: Phase 6 is OPEN — fully implemented and verified in code, awaiting the live two-player
Arena test. Phase 7 has not been started.**

This handoff is written so a new session can finish Phase 6 without chat history. Read together with
`CHESSMANAGER_PHASE_6_LIVE_GAME_POC.md` (detail) and
`CHESSMANAGER_ONLINE_TOURNAMENT_MASTER_PLAN.md` (history).

## 1. What Phase 6 proves

Two ChessManager players join an online tournament from ChessManager only, get paired by Lichess
without ever touching the Lichess UI, and play a complete game on a ChessManager-native screen —
with Lichess remaining the chess server (moves, legality, clocks, results, standings).

## 2. Problems found in real play, and what was done

| Problem | Root cause | Fix |
| --- | --- | --- |
| Move lag | Per-move ownership round-trip to Lichess + one global request queue for all players | Ownership cached 5 min after Lichess confirms it; request queues keyed per token; 1.5 s ongoing-games cache |
| Silent disconnect ("Live" but frozen) | Half-open HTTP stream never errors or ends; platform caps single-response lifetime | 20 s stall watchdog forces reconnect; relay ends its own response at 240 s and aborts upstream; immediate first reconnect, then capped backoff |
| No Game 2 after Game 1 | Arena `pairMeAsap` expires after 1 minute and renewal was bound to the first waiting screen only | Renewal is bound to "no game or game finished", restarted with a `restartKey` from the finished game id |
| Looked like Lichess | Board/pieces/clocks modelled on Lichess | ChessManager design tokens, typography and mobile-first layout; local clock projection between server updates |

## 3. Architecture to preserve

- **One authenticated HTTP stream per game**: browser → ChessManager relay
  (`src/routes/api/board/stream.$gameId.ts`) → Lichess ND-JSON. No polling, no Realtime channel.
- **Authorization order** before any byte is relayed: valid ChessManager session → confirmed
  participant of this tournament → stored grant has `board:play` → Lichess lists this game id among
  *this* player's ongoing games in *this* tournament.
- **Tokens never leave the server.** The browser only ever sends a ChessManager tournament id.
- **Arena lifecycle**: join sends `pairMeAsap=true`; the intent expires in 60 s; the server decides
  every renewal tick (45 s margin); a per-player in-flight lock prevents concurrent renewals; no
  renewal before the Arena starts; a finished game starts a fresh waiting cycle automatically.

Key constants: `STREAM_STALL_TIMEOUT_MS = 20_000`, `RELAY_MAX_LIFETIME_MS = 240_000`,
`ONGOING_CACHE_MS = 1_500`, ownership `VERIFIED_TTL_MS = 5 min`, `PAIRING_RENEWAL_INTERVAL_MS`
(45 s inside the 60 s expiry).

## 4. Current verification state

- Phase 6 focused tests: 34 (stability) + 31 (POC) + 17 (Arena pairing presence) passed.
- All Lichess/online tests: **291 passed, 0 failed** (15 files).
- Whole repo: **2 949 passed, 14 failed** of 2 963. All 14 pre-existing and unrelated to Phase 6
  (branding 3, dashboard 1, clubs rollback 1, payment inbox 1, registration 5, delete-ui 1, settings
  layout 2).
- TypeScript clean. ESLint 0 errors (46 pre-existing warnings).
- Production build with the project's Vercel configuration: **succeeded**.

## 5. The one remaining step

**Current Arena unavailable; real-world Phase 6 verification requires one fresh temporary Arena.**

The previous 10+5 Rapid Arena (`i3Lbp3AS`) has finished. Create exactly **one** temporary 10+5 Rapid
Arena (never more), then with the two existing test players:

**Game 1** — both join from ChessManager only; neither opens the Lichess tournament page or presses
Join there. Verify automatic pairing, then play a meaningful number of moves and check move latency,
opponent-move arrival, clock correctness, no disconnect, and recovery after a deliberate brief
network interruption. Finish the game.

**Game 2** — without rejoining on Lichess and without unnecessary refreshes, verify ChessManager
returns both players to the waiting state, the Arena places them back in the pairing queue, Game 2
is discovered and opens in ChessManager.

Acceptance: A join-from-ChessManager-only, B pairing without Lichess UI, C complete game without an
unexpected disconnect, D Game 2 without manual rejoin, E ChessManager-native experience. Phase 6 is
COMPLETE only when A–D are proven live (E is already verified in code and tests).

## 6. Known limitations to carry forward

1. Board API behaviour for tournament games is only fully provable in live play.
2. Renewal exists only while the waiting screen is open — no scheduler or background worker exists
   in ChessManager by design.
3. One planned stream handover per ~4 minutes of play.
4. The stall watchdog is time-based, so a very quiet position can cause a harmless reconnect.

## 7. Out of scope

Do not start Phase 7, redesign Swiss, or add spectator, broadcast or analytics functionality.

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

## Latency audit outcome (see CHESSMANAGER_PHASE_6_LIVE_GAME_POC.md for the full report)

Measured, not assumed: a Supabase round trip is ~62 ms p50 (82 ms p95) and a Lichess round trip
~99 ms p50 (109 ms p95). Every move used to pay one auth round trip plus four sequential data round
trips — roughly 300 ms of ChessManager's own waiting — before the ~100 ms Lichess move request. Our
authorization work, not Lichess and not the stream, owned the lag.

Fix (minimum change): the four authorization reads are issued together and the resolved player
context is cached for 20 s in `boardGame.server.ts`; participation is still scoped strictly to the
currently linked external tournament, now compared in code. No transport change. No Supabase
Broadcast — Supabase is not, and must not become, the chess transport. No polling and no Realtime
channel exists in the move path.

Guard tests: `tests/online/live-game-latency.test.ts`. Phase 6 remains OPEN pending the live
two-player test.

## Post-fix verification

Authorization round trips per move: 4 sequential (1021 ms p50) -> 4 together (262 ms p50 cold, 0 ms warm).
Server-side move path p50: 1576 ms -> 818 ms cold, 555 ms warm. Session check and Lichess request unchanged.
Cache invalidated immediately on withdrawal, join, revoked access, detach/relink and lost Lichess authorization
via liveAuthorization.server.ts; 14 cache-safety tests. Real-world two-player test still outstanding — Phase 6 OPEN.

## Continuation II — inbound move latency

The earlier fix covered the outbound half of a move only. The inbound half was audited in full:
no artificial delay, no duplicate stream, no database work in the forwarding loop, and a local
harness showed the relay itself costs ~1 ms. The one unexamined candidate was the hosting edge
compressing a streaming response, which buffers small events until it has a worthwhile block —
matching the reported 2–3 s in both directions. Fix: `no-transform` and `content-encoding: identity`
on the relay response. Opt-in `?diag=1` instrumentation now measures T0–T10 in the deployed
environment. No transport, pairing, authorization or token change; still no Supabase Broadcast.
Phase 6 stays OPEN until the live two-player 20-move test confirms it. See
CHESSMANAGER_PHASE_6_LIVE_GAME_POC.md.

---

## Production move latency — substage instrumentation (2026-09-22)

The first production diagnostic run (44 events) narrowed the delay to two
stretches and cleared the browser entirely:

| Stretch | p50 | p95 | max |
| --- | --- | --- | --- |
| T1→T4 move request | 1008 ms | 1519 ms | 1535 ms |
| T5→T7 stream to browser | 424 ms | 575 ms | 655 ms |
| T7→T8 parse | 0 | 1 | 1 |
| T8→T9 state update | 0 | 1 | 1 |
| T9→T10 board repaint | 13 | 30 | 32 |

Both remaining stretches are now split, so the next run names the cause
instead of bounding it.

**Move request (T1→T4)** — `requireSupabaseAuth` records when the request
entered the server (T2) and how long the sign-in check took (T2→T2b), and
passes both on the request context. `submitMove` records permission work
(T2b→T2d), request preparation (T2d→T3), the wait for the player's own
request slot (T3→T3b), and the Lichess call itself (T3b→T4), plus the runtime
region and whether the instance was cold. Timings are returned only when the
game screen asked for them (`?diag=1`); an ordinary move returns exactly what
it returned before.

**Stream delivery (T5→T7)** — the relay stamp now carries two server marks:
when the chunk arrived from Lichess (T5) and when it was written to the
response (T6). T5→T6 is measured on one clock and is exact; T6→T7 is what the
hosting edge and the network cost.

**Stream health** — the browser records *why* each stream ended: `handover`
(the planned end of the bounded relay lifetime, expected roughly every four
minutes), `stalled`, `refused`, or `error`. "Streams opened 2, reconnects 1"
over a long game is the handover and is harmless; any other reason is not.

### Measured outside the deployment

Lichess API round trips from a European host: 57–100 ms including TLS setup,
~15 ms on a warm connection. Lichess is therefore not intrinsically slow; a
T3b→T4 in the hundreds of milliseconds means distance or connection setup,
not the provider.

`vercel.json` pins no `regions`, so functions run in the account's default
region (Vercel's default is `iad1`, Washington DC) while Lichess is in Europe.
That is a plausible several-hundred-millisecond tax on both the move request
and the stream hop. **Not changed** — the diagnostic panel now reports the
region, so the next run confirms it before anything moves.

### One change made

`IDENTITY_TTL_MS` 10 s → 60 s. Ten seconds is shorter than the gap between two
chess moves, so in real play the verified identity was never reused and every
move paid a full remote sign-in check. One minute covers the ordinary gap
while staying far below the token's own lifetime; the cache is still per
token, still dropped on any failed verification, and caches no data query.

Phase 6 remains OPEN pending the next instrumented two-player run.
