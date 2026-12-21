# ADR-0013: Derived Standings & Tie-break Engine

Date: 2026-07-29
Status: Accepted
Supersedes: —
Related: ADR-0003 (no stored standings), ADR-0010 (round lifecycle), ADR-0012 (results engine).

## Context

Phase 10 introduces standings, tie-breaks, and a cross table. The engine
must:

- Consume raw facts already produced by earlier phases (players, rounds,
  pairings, results).
- Reproduce every tie-break present in the reference open-source
  `gambit-pairing` project.
- Never persist a computed row (ADR-0003).
- Be modular and independently unit-testable so future tie-break rules
  or pairing systems can plug in without touching the ranking pipeline.

## Decision

1. **Standings are always derived on read.** No `standings` table, no
   materialised view, no in-database aggregation. The database owns raw
   facts; the app owns interpretation.

2. **Layered engine.**
   - `src/services/standings/compute-stats.ts` builds a `PlayerStatsMap`
     from raw rounds/pairings/results. Pure, dependency-free, order-safe.
   - `src/services/tiebreaks/` exposes one function per tie-break rule
     (`buchholz`, `median`, `sonneborn`, `cumulative`, `simple`,
     `headToHead`) plus a registry in `index.ts`.
   - `src/services/standings/standings.functions.ts` orchestrates the
     comparator, caches group-independent tie-breaks per player, and
     assigns competition ranks.
   - `src/services/crosstable/crossTable.functions.ts` consumes the same
     stats map to emit per-round cells.

3. **Extended tie-break set.** The persisted `tournament.tiebreak_order`
   still uses the finalised DB enum keys (`buchholz`, `buchholz_cut1`,
   `sonneborn_berger`, `cumulative`, `direct_encounter`, `wins`,
   `black_games`). The engine additionally implements `median`
   (USCF Modified Median 34E3), `cumulative_opp`, `progressive`, and
   `most_blacks` for parity with the reference project. Unknown keys are
   ignored silently by `normalizeTiebreakOrder`.

4. **Head-to-head is applied during comparison**, not precomputed, and
   only when every player in the tied cluster has met every other tied
   player. This mirrors FIDE Article 13 and the reference implementation.

5. **Cross table is derived** using the same `PlayerStatsMap`. Cells
   carry `symbol`, `color`, `is_bye`, `pending`, and a running total —
   enough for a print-ready cross-table without extra round-trips.

6. **Server functions are thin wrappers.** They load raw rows and call
   the pure `computeStandings` / `buildCrossTable` functions, so all
   ranking logic is unit-tested without a live database.

## Consequences

- Adding a new tie-break is a single-file change plus a registry entry.
- Every recomputation is O(rounds × pairings) and safe to run per query;
  standings are cheap enough not to need caching at current tournament
  sizes.
- Because nothing is persisted, replaying corrections (e.g. clearing a
  result in Phase 9) instantly updates standings without a migration.
- If tie-break performance ever becomes a bottleneck, the pure functions
  can be memoised per `(tournament_id, results_version)` without any API
  change.

## Alternatives considered

- **Materialised standings table.** Rejected: violates ADR-0003; every
  edit path (Phase 9 corrections, admin overrides in Phase 11) would
  need a write. Derived-on-read is simpler and correct-by-construction.
- **Single monolithic tie-break function.** Rejected: harder to test and
  extend; the reference project itself has drifted between systems.
- **Compute tie-breaks in the database.** Rejected: keeps ranking logic
  out of the schema, avoids duplicated implementations across roles.
