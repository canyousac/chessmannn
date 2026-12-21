# Phase 6 — Final Latency Analysis

Status: **Phase 6 OPEN**. Phase 7 not started.

## 1. The three permission re-reads

Measured: msiva5717 18/21 reused, 3 re-read; sivapullaiahmangali 17/20 reused,
3 re-read. Every re-read cost 684–820 ms; every reuse cost 0 ms.

Cause, from the code path (`src/services/online/boardGame.server.ts`):

- **Cache age.** An entry was served only while younger than `CONTEXT_TTL_MS`
  (60 s). A move made more than a minute after the previous one on the same
  instance paid the full read.
- **Expiration reason.** `missReason` was recorded as `expired` (an entry
  existed and was too old), not `cold`. Both runs used a single Vercel
  instance and opened one stream with no reconnects, so instance churn was not
  the cause in this test.
- **Explicit invalidation.** None occurred: withdrawal, revocation and
  detachment all call `forget*`, and none of those happened during the games.
- **DB duration.** The whole 684–820 ms is the single `authorize_online_player`
  RPC round trip (`dbRoundTrips: 1`, `dbPath: single_rpc`, no fallback).

So the remaining latency was not "too many queries" — it was one query on the
critical path at the end of the cache window.

## 2. What changed (and what did not)

The TTL was **not** simply increased. The re-read exists to *notice* a change,
not to create one, so it no longer blocks the move:

- < 60 s: served from memory, 0 DB calls (unchanged).
- 60 s – 10 min: served from memory **and** a fresh read is taken in the
  background (`revalidating: true`). The database is asked exactly as often as
  before; the move in flight simply does not wait behind it.
- > 10 min (hard bound): the check blocks and is taken fresh. An instance whose
  refreshes keep failing can never serve an old answer indefinitely.
- A refused refresh drops the entry, so the next move is refused by the normal
  rules. A refresh that finishes after an explicit invalidation cannot
  resurrect the entry.

Unchanged: every rule, the single-RPC read, the service-role-only RPC, the
server-only token, game ownership still proven by Lichess against the player's
own token, and immediate invalidation on withdrawal, participant removal,
access revocation, detachment/recreation, disconnect and revoked authorization.

Maximum staleness: one move (previously: none, at a cost of 684–820 ms on that
move). Nothing is trusted from the browser; no browser-supplied player or game
id is accepted.

## 3. Database region — not determined

No database credentials exist in this environment (`.env` is absent), so the
Supabase project region, and the split between query execution, connection
setup and Vercel→Supabase network, could **not** be measured. Not guessed here.

Measured from this sandbox only: `lichess.org` TLS handshake 76 ms, total
83 ms — consistent with the 83–243 ms Lichess figures in production.

## 4. Region canary — unavailable

No Vercel project access from this environment, so iad1 vs bom1 vs an EU region
could not be benchmarked. Documented and stopped, as instructed. Production
region unchanged.

## 5. Untouched

Board API, stream architecture, Arena pairing, `pairMeAsap`, the board, move
transport, the relay. No Broadcast, Postgres Changes, Redis, WebSocket or
worker was added.
