# Phase 6 — Authorization Latency Optimization

Status: **Phase 6 OPEN. Phase 7 NOT STARTED.**

## 1. Root cause: why the cache missed

The sign-in check (`requireSupabaseAuth`) called `supabase.auth.getUser(token)` —
a full remote HTTPS round trip to the auth service — on every cache miss, before
any tournament permission was read and long before the move reached Lichess.

The verified identity was remembered in a plain `Map` inside the serverless
process. That map is **process-local**. The hosting platform runs many
short-lived instances of the same function concurrently and routes each request
to whichever instance is free, so consecutive moves by the same player routinely
land on an instance that has never seen their token. This, not TTL expiry, is
why reuse was only 15/21 and 16/21 in real play:

- the window (10 s, later 60 s) was already longer than the gap between moves;
- a cold or simply different instance starts with an empty map;
- every such request paid the remote check (~250 ms measured) before Lichess'
  own ~240 ms p95.

The permission read had the same shape: a process-local `contexts` map with a
20 s window, backed by four parallel Supabase reads
(`online_tournament_integrations`, `online_tournament_participants`,
`player_lichess_accounts`, plus token decryption) on every miss. Its window was
also shorter than the sign-in window, so the two caches missed independently.

## 2. The fix (smallest safe change — no new infrastructure)

**Local signature verification.** Supabase signs access tokens with a key whose
public half it publishes at `/auth/v1/.well-known/jwks.json`. The token is now
verified with `jose` (`createRemoteJWKSet` + `jwtVerify`) — mathematics instead
of a network call. This takes well under a millisecond and works identically on
a brand-new instance, so it removes the cache-miss cliff rather than papering
over it. The in-memory cache is kept, but it is now an optimisation on top of an
already-fast path instead of the only fast path.

**Same check for the stream relay.** `/api/board/stream/$gameId` used its own
`auth.getUser` call; it now uses the shared `verifyAccessToken`.

**Windows aligned.** `CONTEXT_TTL_MS` 20 s → 60 s, matching the sign-in window,
so the two no longer miss on different schedules.

### Security is not weakened
- The signature is verified on **every** request against the project's own
  published keys; a forged or tampered token fails.
- Issuer, audience (`authenticated`) and expiry are still enforced, so a token
  from another project or an expired token is refused.
- Projects still signing with the legacy shared secret cannot be verified
  locally and **fall back to the original remote check**, unchanged.
- Every data query still runs through Supabase as that user: row-level security
  remains the real gate.
- Cache keys are still per token and per `userId:tournamentId`; nothing is
  shared across users or tournaments, and withdrawal, revoked participant
  access, detached tournaments and re-granted Lichess authorization all clear
  entries immediately rather than waiting for a window to lapse.

## 3. The broken T6→T7 metric

T6 is stamped on the server's clock and T7 on the browser's, so the subtraction
measured the gap between two unsynchronised clocks as much as network time —
hence one player seeing ~640 ms and the other ~-104 ms for the same stretch. A
negative travel time is impossible; the figure was never a latency.

`src/lib/online/clock-sync.ts` fixes this: before a measured game the browser
probes the server clock five times (`getServerClock`, diagnostics only — it
returns a timestamp and nothing else). For the **fastest** round trip the two
directions are closest to equal, so the offset is the difference between that
trip's midpoint and the server's reported time, accurate to about half that
round trip. The panel now shows the corrected figure labelled
`estimated ±N ms`, clamped at zero, and shows `not calibrated` rather than
inventing a number. T5→T6 stays as it was: one clock, exact.

## 4. Measurements

Server-side instrumentation is in place and unchanged in shape: `T1→T4`
(`totalMs`), `T2→T2b` (`authMs`, now also `authLocal`), `T2b→T2d`
(`authorizeMs`, now also `authorizeCached`), `T3b→T4` (`lichessMs`), plus
`region` and `coldStart`; stream side reports `T5→T6` exact and corrected
`T6→T7`; browser side reports `T7→T8`, `T8→T9`, `T9→T10`.

**Not yet captured:** the before/after p50/p95/max table and the 20+ real moves
between msiva5717 and sivapullaiahmangali require two signed-in humans playing a
live Lichess game. That cannot be run from here. Open `?diag=1` on the game
screen and play the session; the panel now reports each stretch, whether the
sign-in check avoided a remote call, and whether the permission context was
reused. Expected effect from the change: `T2→T2b` collapses to sub-millisecond
on *every* request rather than on ~70% of them, removing roughly 250 ms from the
quarter of moves that previously missed.

Two further items also need that live session: the isolated 7460 ms browser
outlier (one-off, not reproducible from source) and the ~240 s relay handover
(`RELAY_MAX_LIFETIME_MS`), which the panel reports as `streamsOpened`,
`reconnects` and a `handover` reason — a planned end, not a disconnect.

## 5. Tests

- New: `tests/online/phase6-auth-latency.test.ts` — **27 tests** covering the
  claim rules (issuer, audience, expiry, subject), which tokens are verified
  locally versus remotely, that a forged/legacy/undecidable token is still
  refused, per-token cache scoping and bounded reuse, the shared check in the
  stream relay, permission-cache scoping and invalidation, clock calibration
  (offset, margin, clamping, uncalibrated), and that no token or key can reach
  the browser.
- Updated: `tests/online/live-game-cache-safety.test.ts` (window bound 30 s →
  60 s, with rationale), `tests/online/live-game-poc.test.ts` (relay now asserts
  the shared sign-in check).
- `tests/online` + `tests/lichess`: **384 tests passing**.

## 6. Build status

- TypeScript: clean.
- ESLint: clean (0 errors; 46 pre-existing warnings).
- Production build: succeeds.
- Full suite: 3042 passing, 14 failing — all in registration/branding/dashboard
  UI files that predate this work and are untouched by it.

## 7. Stop

Phase 6 stays **OPEN** pending the live two-player measurement session.
**Do not start Phase 7.**
