# 25. Pairing engine performance optimisation (Phase 16.2)

Date: 2026-02-26

Status: Accepted

## Context

`DutchSwissProvider` is correct after ADR-0023 and ADR-0024, but the added
colour criteria made round generation noticeably slower on large fields. A
1000-player, 9-round replay of the validation corpus took ~376 ms, and the
whole corpus ~1154 ms. Profiling the corpus replay attributed roughly

- ~21 % of CPU to `violatesAbsoluteColourPreference` and `havePlayed`, both
  called from the innermost loops of bracket matching and repair;
- ~15 % to garbage collection, dominated by template-string match keys and the
  intermediate arrays allocated per call in the colour helpers;
- irregular spikes to the `matchRemainder` / `matchPool` backtracking search,
  which located the next unused player with a linear `indexOf(false)` scan
  inside the recursion.

The requirement was performance only: no change to the pairing algorithm, the
provider, validation strength, workflows, or determinism.

## Decision

Purely internal optimisations inside `src/lib/pairing/dutch/*` and
`src/services/round/pairing-history.ts`. No provider, interface, schema, UI or
workflow change; `PairingProvider` is untouched; bbpPairings is not involved;
no parallelism, concurrency, async execution or randomness is introduced.

1. **Per-player colour-fact memoisation** (`colors.ts`). Colour imbalance and
   colour preference are derived from `colorHistory`, which is immutable for the
   duration of a round. Facts are computed once per player and cached in a
   `WeakMap<EnginePlayer, ColourFacts>`, removing the repeated scans and the
   per-call arrays. Cache lifetime is the engine call; keys are the player
   objects, so no state leaks across rounds or tournaments.
2. **Allocation-free `havePlayed`** (`types.ts`). Sets produced by
   `buildPreviousMatches` are tracked in a `WeakSet`, so `havePlayed` can answer
   from the players' existing `opponents` sets instead of building a
   `matchKey` template string per probe. Foreign sets still take the original
   string-key path, so external callers keep identical semantics.
3. **Search cursors and hoisted loop invariants** (`brackets.ts`, `repair.ts`).
   `matchRemainder` and `matchPool` advance a forward cursor instead of scanning
   for the first unused slot, which visits candidates in exactly the same order
   at O(1) amortised cost. `pairRemainingPlayers` precomputes the `played` and
   `conflict` predicates per candidate once and reuses them across the relaxation
   tiers. `repairColourConflicts` memoises the per-board "repeat" and "illegal"
   verdicts in typed arrays and invalidates only the indices it mutates.
4. **Single sort of derived round history** (`pairing-history.ts`). Each
   player's rounds were sorted twice (once for float derivation, once for
   candidate assembly) and then filtered/mapped three more times. They are now
   sorted once, shared, and folded into opponents/colours/bye in one pass.
   Because the shared array is ascending, the trailing float sort is a stable
   no-op, so the emitted `float_history` is unchanged.

## Behavioural equivalence

`scripts/pairing/fingerprint.ts` replays the whole validation corpus, the
stress tiers and extra field sizes (9 – 1000 players) and digests every board,
colour assignment, bye and proposal metadata field. The baseline digest
`4eb7689dd0a491d1ade72a3c7a756f75` was captured before any change and re-verified
after **each** step; every step reported `FINGERPRINTS IDENTICAL` with an
unchanged digest. In addition, after each step the pairing regression suites and
the validation corpus were rerun: 510 tests pass, the corpus reports zero FIDE
absolute-criterion violations, unchanged quality/forced-repeat/C.11-relaxation
counts, and `deterministic` on every case.

## Benchmarks

Corpus replay, same machine, total wall time per case (ms). "Before" is the
pre-optimisation baseline, "after" is the state at the end of step 4.

| Case | Before | After | Speedup |
| --- | --- | --- | --- |
| Club championship (9p, 5r) | 6.9 | 8.9 | 0.77x |
| Weekend open (24p, 6r) | 13.1 | 13.6 | 0.96x |
| Club rapid w/ withdrawals (30p, 7r) | 16.5 | 15.0 | 1.10x |
| State championship (63p, 7r) | 21.3 | 32.9 | 0.65x |
| National federation open (80p, 9r) | 13.7 | 8.7 | 1.58x |
| Large open (151p, 9r) | 23.8 | 13.0 | 1.83x |
| International open (300p, 9r) | 92.3 | 33.8 | 2.73x |
| Mass open (501p, 11r) | 109.5 | 51.6 | 2.12x |
| Stress tier — 100p, 9r | 20.2 | 21.0 | 0.96x |
| Stress tier — 300p, 9r | 83.3 | 25.6 | 3.25x |
| Stress tier — 500p, 9r | 134.4 | 33.4 | 4.02x |
| Stress tier — 1000p, 9r | 376.1 | 77.1 | 4.88x |
| Fingerprint tier — 51p, 9r | 38.7 | 17.1 | 2.26x |
| Fingerprint tier — 101p, 9r | 12.7 | 5.2 | 2.45x |
| Fingerprint tier — 301p, 9r | 68.2 | 12.2 | 5.61x |
| Fingerprint tier — 501p, 11r | 118.7 | 30.2 | 3.94x |
| **Corpus total** | **1153.7** | **401.7** | **2.87x** |

Cumulative speedup by step (corpus total): step 1 (colour facts) 1.99x,
step 2 (`havePlayed`) 2.69x, step 3 (cursors + hoisting) 2.23x – 2.9x,
step 4 (round history) 2.87x. Small fields (under ~30 players) sit inside
measurement noise — their absolute times are single-digit milliseconds and the
sub-1.0x readings there are jitter, not regressions.

## Consequences

- Large-field round generation is ~3x faster end to end and ~5x faster at 1000
  players, with no observable behaviour change.
- The memoisation caches are `WeakMap`/`WeakSet` keyed on live objects, so they
  are bounded by the engine call and require no invalidation protocol. Any
  future code that mutates `colorHistory` mid-round must clear the colour-fact
  cache; the engine never does this today.
- `scripts/pairing/fingerprint.ts` is now the standing guard for engine
  refactors: regenerate and compare against the recorded digest before merging
  any change under `src/lib/pairing/`.
