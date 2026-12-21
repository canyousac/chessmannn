# Pairing Validation Report — Phase 16.1.1

Date: 2026-08-01
Engine under test: `DutchSwissProvider` (internal FIDE Dutch engine, Phase 16.1 / ADR-0023)
Status: **Validation complete — two colour-criterion defects found, awaiting approval before any fix**

No production code, schema, provider, migration or UI was changed by this phase.

## 0. Method

Every tournament is replayed round by round through the _production_ path:

```
roster + played history
  → src/services/round/pairing-history.ts  (buildPairingCandidates, derived — ADR-0003)
  → DutchSwissProvider.generate({ ..., total_rounds })
  → audit of the produced round against the FIDE checklist
  → results applied, next round generated
```

Added tooling (development-only, never imported by the app):

| File                                               | Purpose                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `scripts/pairing/validation/simulate.ts`           | Round-by-round tournament replay incl. withdrawals, late entries, pre-existing byes         |
| `scripts/pairing/validation/audit.ts`              | FIDE checklist auditor + determinism signature                                              |
| `scripts/pairing/validation/tournaments.ts`        | Validation corpus and synthetic stress tiers                                                |
| `scripts/pairing/validation-suite.ts`              | CLI: `bunx vite-node scripts/pairing/validation-suite.ts -- --json .validation/report.json` |
| `tests/pairing/real-tournament-validation.test.ts` | Regression suite locking in the guarantees measured here                                    |

Result model: deterministic and reproducible (`1-0`, `0-1`, `½-½` cycling by round), chosen so score
groups stay wide and colour pressure builds realistically rather than collapsing into a rating ladder.

### Corpus sourcing — limitation stated up front

Official published pairing sheets (FIDE handbook worked examples, JaVaFo reference outputs, federation
TRF archives) could **not** be ingested in this environment: the FIDE handbook chapter C.04.3 is prose
without machine-readable per-round pairing tables, and no TRF archive was reachable as structured data.
The corpus therefore reconstructs the _shape_ of real events — field size, rating spread, round count,
withdrawals, late entries, prior byes — rather than reproducing a specific named event's player list.
Consequently comparisons are made against the **FIDE rule set itself** (an auditor implementing the
absolute and relative criteria) rather than against a third-party pairing sheet. Class A/B/C/D
classification is applied to rule conformance, not to board-for-board identity with another engine.
This is the single largest remaining gap and is carried into §6.

## 1. Tournament list

| #    | Tournament               | Tier       | Players                | Rounds | Real-world facts modelled                                        |
| ---- | ------------------------ | ---------- | ---------------------- | ------ | ---------------------------------------------------------------- |
| 1    | Club championship        | small      | 9                      | 5      | Odd field every round, bye rotation                              |
| 2    | Weekend open             | small      | 24                     | 6      | Even field, dense score groups                                   |
| 3    | Club rapid               | small      | 30                     | 7      | 2 withdrawals, 1 late entry, 1 prior bye holder                  |
| 4    | State championship       | medium     | 63                     | 7      | Odd medium field                                                 |
| 5    | National federation open | medium     | 80                     | 9      | Long schedule, heavy late colour pressure                        |
| 6    | Large open               | large      | 151                    | 9      | Crosses the >50-player simplified path from round 6; withdrawals |
| 7    | International open       | large      | 300                    | 9      | Upper bound of the large tier                                    |
| 8    | Mass open                | very large | 501                    | 11     | Odd very-large field, mid-event withdrawals                      |
| 9–12 | Stress tiers             | stress     | 100 / 300 / 500 / 1000 | 9 each | Coverage, duplicates, byes, determinism, performance             |

## 2. Comparison summary

| Tournament               | Boards | Coverage | Duplicates | Rematches (C1) | Bye allocation | Determinism | Absolute colour violations | 3× same colour |
| ------------------------ | ------ | -------- | ---------- | -------------- | -------------- | ----------- | -------------------------- | -------------- |
| Club championship (9)    | 20     | pass     | pass       | 0              | pass           | pass        | 0 (0.0%)                   | 0              |
| Weekend open (24)        | 72     | pass     | pass       | 0              | pass           | pass        | 6 (8.3%)                   | 6              |
| Club rapid (30)          | 100    | pass     | pass       | 0              | pass           | pass        | 5 (5.0%)                   | 5              |
| State championship (63)  | 217    | pass     | pass       | 0              | pass           | pass        | 43 (19.8%)                 | 32             |
| National open (80)       | 360    | pass     | pass       | 0              | pass           | pass        | 68 (18.9%)                 | 50             |
| Large open (151)         | 667    | pass     | pass       | 0              | pass           | pass        | 75 (11.2%)                 | 61             |
| International open (300) | 1350   | pass     | pass       | 0              | pass           | pass        | 166 (12.3%)                | 143            |
| Mass open (501)          | 2735   | pass     | pass       | 0              | pass           | pass        | 412 (15.1%)                | 311            |
| Stress 100               | 450    | pass     | pass       | 0              | pass           | pass        | 68 (15.1%)                 | 51             |
| Stress 300               | 1350   | pass     | pass       | 0              | pass           | pass        | 152 (11.3%)                | 119            |
| Stress 500               | 2250   | pass     | pass       | 0              | pass           | pass        | 242 (10.8%)                | 182            |
| Stress 1000              | 4500   | pass     | pass       | 0              | pass           | pass        | 343 (7.6%)                 | 279            |

Checklist status:

| Item                            | Verdict                                                                                                                    |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Score groups                    | Pass — brackets formed by equal score, residents + downfloaters                                                            |
| Float direction                 | Pass — floats always downward; max score distance on a board ≤ 5 half-points in the worst stress tier, ≤ 1 in small events |
| Float history                   | Pass — derived per round and consumed by C.19/C.20                                                                         |
| Bye allocation                  | Pass — exactly one bye iff the active field is odd; no repeat bye occurred anywhere in the corpus                          |
| Colour preference (mild/strong) | Pass in aggregate; unmet strong preferences are bounded and reported per round                                             |
| Absolute colour preference      | **Fail — see §3.1 (class D)**                                                                                              |
| Colour balancing                | Pass — imbalance never exceeded ±2                                                                                         |
| Repeat avoidance (C1)           | Pass — 0 rematches, 0 forced repeats across 14 371 boards                                                                  |
| Last-round behaviour / C3       | **Fail — see §3.2 (class D, 1 board per final round)**                                                                     |
| C11 (three identical colours)   | Partial — enforced where a legal orientation exists; relaxations are a downstream symptom of §3.1                          |
| Pairing determinism             | Pass — identical signatures across repeated runs, all 12 tournaments                                                       |
| Complete player coverage        | Pass — every active player seated exactly once, every round, all tiers                                                     |

## 3. Differences and defects

Classification: **A** exact match · **B** different but equally legal · **C** quality difference ·
**D** FIDE rule violation.

### 3.1 Class D — absolute colour preference is only enforced in the final round

**Observation.** From round 3 onward, 7.6–19.8% of boards pair two players who both hold an _absolute_
colour preference for the same colour. Example (State championship, round 3, board 9): Player 32
(history `B,B`) meets Player 48 (history `B,B`); both are absolutely due White, so one of them plays a
third consecutive Black.

**Root cause.** `src/lib/pairing/dutch/history.ts` → `meetsAbsoluteCriteria()` applies the
same-absolute-preference exclusion **only when `currentRound === totalRounds`**. FIDE C.04.3 treats
that exclusion as absolute in _every_ round (the last-round exception applies to topscorers, not to
the rule itself). The sibling helper `arePlayersCompatible()` — used only by the greedy fallback —
already enforces it in all rounds, so the engine contains both readings.

**Impact.** Legality: boards violate an absolute criterion, so an arbiter using FIDE-certified software
would produce different pairings. Practically visible as the C.11 relaxation counter being non-zero
(279 relaxations in the 1000-player tier) — the relaxations are a _symptom_, not the cause: two players
who are both due White cannot both be satisfied whatever orientation the C.11 pass chooses. Coverage,
rematch avoidance and determinism are unaffected.

**Minimal fix (proposed, not applied).** In `meetsAbsoluteCriteria`, hoist the
`hasAbsoluteColorPreference(p1) && hasAbsoluteColorPreference(p2) && samePreference` exclusion out of
the `currentRound === totalRounds` branch, keeping the topscorer exemption for the final round only.
That is a ~6-line change in one function, no signature change, no provider or schema change. It will
shift bracket candidate selection, so ADR-0011 parity fixtures must be re-run and any expected-output
drift explained before acceptance. A fallback relaxation must remain for fields where no legal
arrangement exists, reported through `metadata.relaxed_color_constraints`.

### 3.2 Class D — one final-round board bypasses C3

**Observation.** In 6 of the 10 audited multi-round events, exactly **one** board in the final round
pairs two non-topscorers with the same absolute colour preference (30-player: 1/14 boards; 63-player:
1/32; 80-player: 1/40). Re-checking those boards with `meetsAbsoluteCriteria` confirms the engine's own
criterion would have rejected them.

**Root cause.** The terminal fallbacks that guarantee coverage — `pairRemainingPlayers` and the
`enforceRoundCoverage` re-pairing of leftovers in `src/lib/pairing/dutch/repair.ts` — filter only on
`previous` (rematch avoidance). They are colour-blind by construction, so the last leftover pair of a
round can breach C3 even though every bracket-produced board respects it. The count of exactly one per
round matches the single leftover pair the fallback creates.

**Impact.** Confined to the final round and to at most one board per round; coverage is never sacrificed
(that ordering is deliberate — ADR-0023 makes C1/coverage absolute). Nevertheless it is a rule
violation on the most visible round of an event.

**Minimal fix (proposed, not applied).** Give the terminal fallbacks the same legality predicate the
bracket path uses (`meetsAbsoluteCriteria` with `currentRound`/`totalRounds` threaded through), and
relax to the current colour-blind behaviour only when no legal arrangement exists — reporting the
relaxation in `PairingProposal.metadata` exactly as forced repeats are reported today. Estimated
~20 lines in `repair.ts` plus threading two existing parameters. No architectural change.

### 3.3 Class C — quality observations (no action requested)

- Unmet **strong** (non-absolute) colour preferences occur at a low rate and are consistent with normal
  Swiss practice in constrained brackets.
- Score-group distance on a floated board reached 5 half-points in the 100- and 500-player stress
  tiers. Legal, but a FIDE-certified engine would usually find a tighter float. Related to the
  still-open bracket transposition/exchange search noted in ADR-0023.
- Bye rotation: no player received a second bye anywhere in the corpus, including the 501-player event
  with mid-event withdrawals.

### 3.4 Class A/B

All rounds in tournament 1 (9 players, 5 rounds) are clean on every checklist item — the tier where an
arbiter has the least freedom, and therefore the tier where an exact match with reference software is
most likely. For the remaining events, board-for-board equivalence with an external engine could not be
established (see §0 limitation); every audited difference from the _rule set_ is itemised in §3.1–§3.3.

## 4. FIDE compliance observations

| Criterion                                 | Status                                                                |
| ----------------------------------------- | --------------------------------------------------------------------- |
| C1 — no rematch                           | Fully enforced; `forced_repeats` empty across the entire corpus       |
| Complete coverage / single bye            | Fully enforced at every field size, including 501 and 1001 odd fields |
| C3 — last round, same absolute preference | Enforced in bracket pairing, bypassed by the terminal fallback (§3.2) |
| Absolute colour preference, rounds 1..n−1 | Not enforced (§3.1)                                                   |
| C.11 — three identical colours            | Enforced where a legal orientation exists; relaxations tracked        |
| C.19/C.20 — float history                 | Active and consuming derived float history                            |
| Determinism                               | Absolute: identical input yields identical boards                     |

## 5. Performance

Engine time only (`DutchSwissProvider.generate`), single run, node 22 in the dev sandbox:

| Field | Rounds | Total engine time | Slowest round |
| ----- | ------ | ----------------- | ------------- |
| 9     | 5      | 6.5 ms            | 2.8 ms        |
| 63    | 7      | 33.8 ms           | 23.7 ms       |
| 151   | 9      | 35.8 ms           | 13.8 ms       |
| 300   | 9      | 45.4 ms           | 13.3 ms       |
| 501   | 11     | 57.7 ms           | 12.9 ms       |
| 1000  | 9      | 54.1 ms           | 23.4 ms       |

Scaling is effectively linear in field size; the worst single round in the corpus is 24.6 ms
(500-player stress tier). Pairing generation is far inside an interactive request budget, and the
regression suite asserts a 2000 ms per-round ceiling.

## 6. Remaining gaps

1. **No third-party oracle comparison.** bbpPairings is not installed in this environment and cannot
   run on the serverless runtime (ADR-0022); `scripts/pairing/differential-harness.ts` runs and emits
   TRF files per round, but without `BBP_BIN` it reports "bbpPairings not run". No JaVaFo comparison was
   possible either. Board-for-board equivalence with certified software therefore remains unverified.
2. **No named real event replayed from a published pairing sheet** (§0). The corpus models real event
   shapes, not real player lists.
3. **Acceleration** is still unimplemented (carried over from ADR-0023).
4. **Bracket transposition/exchange search is not exhaustive**, visible as occasional wide floats (§3.3).
5. Colour defects §3.1 and §3.2 are open and unfixed pending approval.

## 7. Recommendations

### Production readiness score

| Dimension                                           | Score        | Note                                                                  |
| --------------------------------------------------- | ------------ | --------------------------------------------------------------------- |
| Structural correctness (coverage, duplicates, byes) | 10 / 10      | Zero defects, all tiers                                               |
| Opponent history (C1)                               | 10 / 10      | Zero rematches, zero forced repeats                                   |
| Determinism                                         | 10 / 10      | Reproducible signatures                                               |
| Performance                                         | 10 / 10      | Linear, sub-25 ms worst round at 1000 players                         |
| Colour criteria                                     | 4 / 10       | Two class-D defects (§3.1, §3.2)                                      |
| Float quality                                       | 7 / 10       | Correct direction; occasionally wide                                  |
| External verification                               | 3 / 10       | No certified-engine comparison yet                                    |
| **Overall**                                         | **7.5 / 10** | Was 9/10 after Phase 16.1 on the strength of untested colour handling |

Suitable today for club and internal events. Not yet recommended for FIDE-rated events where an
arbiter must defend colour allocation against certified software.

### Recommendation for Phase 16.2

**Phase 16.2 — Colour Criteria Correctness.** Scope, in order:

1. Fix §3.1 (absolute colour preference in all rounds) — smallest change, largest legality gain.
2. Fix §3.2 (colour-aware terminal fallback with reported relaxation).
3. Re-run this validation suite; the two `it.skip` cases in
   `tests/pairing/real-tournament-validation.test.ts` become the acceptance tests and must be
   un-skipped and green.
4. Re-run the ADR-0011 parity fixtures and record any expected-output drift in a new ADR
   (colour-criterion enforcement is an engine behaviour change and needs one).
5. Optional, if a `bbpPairings` binary can be provisioned in CI: run the existing differential harness
   over the same corpus and append a class A/B breakdown to this report.

Explicitly out of scope for 16.2: acceleration, bbpPairings integration, provider replacement, schema,
UI.

## Appendix — reproducing this report

```bash
bunx vite-node scripts/pairing/validation-suite.ts -- --json .validation/report.json
bunx vitest run tests/pairing
BBP_BIN=/path/to/bbpPairings bunx vite-node scripts/pairing/differential-harness.ts --players 100 --rounds 9
```

---

## 8. Phase 16.1.2 update (resolved)

Defects §3.1 and §3.2 are fixed — see
[ADR-0024](../architecture/adr/0024-fide-colour-criteria-hardening.md).

Re-run of the same corpus after the fix:

| Field | Rounds | Absolute violations | Rematches / forced repeats | Deterministic | Total | Slowest round |
| ----- | ------ | ------------------- | -------------------------- | ------------- | ----- | ------------- |
| 9     | 5      | 0 | 0 | yes | 14 ms  | 5 ms   |
| 63    | 7      | 0 | 0 | yes | 26 ms  | 16 ms  |
| 151   | 9      | 0 | 0 | yes | 43 ms  | 13 ms  |
| 300   | 9      | 0 | 0 | yes | 64 ms  | 18 ms  |
| 501   | 11     | 0 | 0 | yes | 127 ms | 42 ms  |
| 1000  | 9      | 0 | 0 | yes | 433 ms | 329 ms |

"No FIDE absolute-criterion violations across the corpus." The two acceptance
tests in `tests/pairing/real-tournament-validation.test.ts` are un-skipped and
green; the full suite is 510/510.

Updated scores: Colour criteria **9 / 10** (only mathematically forced
relaxations remain, all reported via `metadata.colour_relaxations`);
Performance **8 / 10** (still linear and far inside the interactive budget, but
~8x the Phase 16.1.1 timings at 1000 players); **Overall 9 / 10**. External
verification (gap 1) and named-event replay (gap 2) remain open.

### Revised recommendation for Phase 16.2

1. Provision a bbpPairings/JaVaFo oracle in CI and run the existing differential
   harness over this corpus (the last unverified dimension).
2. Reduce the colour-repair cost (incremental conflict detection rather than
   re-matching) back toward the Phase 16.1.1 timings.
3. Bracket transposition/exchange search completeness (wide floats, §3.3).
