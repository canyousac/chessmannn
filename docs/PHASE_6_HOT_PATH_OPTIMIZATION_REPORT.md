# Phase 6 — Final Hot-Path Optimization Report

Status: **OPEN** (Phase 7 not started.)

Scope of this pass: the *permission validation* step of the move path, plus a
region analysis. The sign-in (authentication) implementation from the previous
pass is untouched — it is measured as solved (21/21 local verifications, no
remote call) and is treated as locked.

---

## 1. Root cause of the permission cache misses

Measured before this pass: permission p50 0 ms, p95 674–700 ms, max 709–901 ms,
cache reuse only 13/21 per player.

Three independent causes, all confirmed by reading the executed path:

1. **A miss cost four sequential database round trips.** `authorizePlayer` read
   the online-tournament integration, the participant row, the Lichess account
   row, and then the encrypted token through a *second* admin-client read. Each
   read was its own network round trip to a database in Europe; the p95 figure
   is essentially four round trips stacked.
2. **Misses were unavoidable on a fresh instance.** The cache lives in one
   process's memory, and the hosting platform runs many short-lived instances.
   A player's moves land on instances that have never seen them, so the reuse
   rate could never reach 21/21 no matter how long the window was.
3. **No visibility.** A miss reported nothing about *why* it missed, so a cold
   instance and an expired window were indistinguishable in the diagnostics.

## 2. The optimization (exact changes)

- **One round trip instead of four.** New security-definer RPC
  `authorize_online_player(p_profile_id, p_tournament_id)`
  (`db/migrations/20260882000000_online_move_authorization_rpc.sql`) returns
  every fact the decision needs — integration status/provider/external
  tournament, participant state and external id, Lichess username/user id,
  connection status, scopes, and the *encrypted* token — in a single call.
  `readFactsViaRpc` uses it; `readFactsSeparately` (the original four parallel
  reads) remains as an automatic fallback when the function is not present, so
  deployment order cannot break play.
- **Token decryption without a second read.** `decryptStoredValue` in
  `lichess.server.ts` decrypts the ciphertext the RPC already returned;
  `decryptStoredToken` now delegates to it.
- **Aligned windows.** `CONTEXT_TTL_MS` is 60 s, the same bound as the sign-in
  window and comfortably longer than the gap between real moves.
- **Miss attribution.** Every authorization now reports `cached`, `ageMs`,
  `missReason` (`cold` | `expired` | `none`), `dbRoundTrips`, `dbMs` and
  `dbPath` (`cached` | `single_rpc` | `separate_reads`), plus the serving
  `instanceId` and its request ordinal. These surface in the `?diag=1` panel as
  *Permission re-read*, *Database round trips*, *Database time*, *Server
  instances used* and *This instance*, so a low reuse rate can be attributed to
  instance spread rather than guessed at.

Expected effect on a miss: one round trip instead of four, i.e. roughly a
quarter of the previous p95 on the same network path. Hits remain 0 ms and
0 round trips.

## 3. Authorization safety — nothing weakened

- Every rule still runs in application code, on the same facts: integration
  `linked` and not detached, participant `joined` **in the currently linked
  external tournament**, account `connected`, board scope present, token
  decryptable, and game ownership still proved against Lichess before a game id
  is accepted.
- The RPC is `STABLE`, pins `search_path = public`, and is executable by
  `service_role` only — `anon` and `authenticated` are revoked. It returns
  facts, never a decision, and never a plaintext token.
- Cache keys remain player + tournament; no cross-user or cross-tournament
  reuse is possible. Withdrawal, organizer revocation, detach/relink and a
  re-granted Lichess authorization all clear entries immediately, never on TTL.
- The browser remains non-authoritative throughout.

## 4. Region analysis (no production change made)

Measured from this sandbox (a non-US edge), three samples each:

| Target | DNS | Connect | TLS | Total |
| --- | --- | --- | --- | --- |
| lichess.org | 3–9 ms | 17–24 ms | 46–76 ms | **60–91 ms** |
| project database (REST) | 10–17 ms | 15–22 ms | 64–76 ms | **83–100 ms** |

The database responds behind an **AMS** (Amsterdam) edge; Lichess is also
European. Production runs in **iad1** (US East). That geography explains the
remaining shape of the numbers: from iad1 each database round trip and each
Lichess call crosses the Atlantic, so the pre-existing ~240 ms Lichess p50 and
the per-round-trip database cost are both dominated by distance, not by code.

Implication, stated but **not acted on** (region change is out of scope for this
pass): moving the deployment region closer to the database and to Lichess would
reduce both the residual permission cost and the Lichess leg. Collapsing four
round trips into one already removes three trans-Atlantic crossings per miss,
which is the part achievable without a region change.

Limitation: alternate-region execution is not available here, so the benefit of
a region move is reasoned from these measurements rather than measured directly.

## 5. Stream

Unchanged in this pass. The relay still verifies the session with the shared
local check (`verifyAccessToken`), and Lichess remains authoritative:
browser → our server → Lichess Board API for moves, Lichess stream → our server
→ browser for updates.

## 6. Verification

- Online suites: **397 passing / 397** across 19 files, including the new
  `phase6-permission-cache.test.ts` (16 tests: cold miss = 1 RPC, RPC argument
  shape, hit = 0 database calls, fallback = 4 separate reads, cross-user and
  cross-tournament isolation, cache-key shape, game-ownership scoping,
  withdrawal / revocation / player-wide / tournament-wide invalidation,
  recreation mismatch, draft-and-detached refusal, missing board scope, rules
  in application code, service_role-only and ciphertext-only).
- Full suite: 3058 passing, 14 failing — the same 14 pre-existing failures
  unrelated to online play (tournament settings layout and similar
  source-shape assertions) that predate this work.
- TypeScript: clean. ESLint: 0 errors (46 pre-existing warnings).
- Production build: succeeded.

## 7. Outstanding before Phase 6 can close

1. Apply `20260882000000_online_move_authorization_rpc.sql` to the project
   database (until then the code runs the four-read fallback, correct but slow).
2. Re-run the two-real-player test: 20+ combined moves with `?diag=1` on both
   game pages, sampling moves 1/5/10/15/20, and record T1→T4, T2→T2b, T2b→T2d,
   T3b→T4, T5→T6, T6→T7, T7→T10, permission reuse rate, database round trips,
   instance spread, cold starts and stream reconnects.
3. Decide on the region question with those numbers in hand.

Phase 6 stays **OPEN** until the latency and stability acceptance tests are
satisfied against real play. Phase 7 has not been started.
