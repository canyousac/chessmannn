# Pairing Engine Audit — FIDE Compliance

**Date:** 2026-07-31
**Scope:** `src/lib/pairing/**`, `src/services/round/**`, `src/services/playoffs/**`, `tests/pairing/**`, `tests/playoffs/**`
**Method:** static reading of the current implementation plus read-only execution of the shipped providers (no source modified).
**Rule:** anything not demonstrable from the code is marked *Unable to verify from implementation.*

---

## 1. Overall architecture

```
rounds.functions.generateRound (server fn, requireSupabaseAuth)
  └─ pairing-history.buildPairingCandidates   ← derives score/opponents/colours from persisted rounds (ADR-0003)
       └─ compute-stats.computePlayerStats    ← shared with the Standings Engine
  └─ pairing/index.getPairingProvider(tournament.pairing_system)
       ├─ DutchSwissProvider  → lib/pairing/dutch/* (10 modules)
       ├─ RoundRobinProvider  → lib/pairing/round-robin/{berger,schedule}
       └─ PlaceholderProvider (manual + unknown-system fallback)
  └─ rounds.schema.validatePairingSet         ← server-side structural guard
  └─ persist rounds + pairings
```

Boundaries are clean: providers are pure functions of `PairingRequest`, the UI never learns which provider ran, and pairing inputs are derived rather than stored. The Standings Engine is the single source of score/colour/opponent truth (`pairing-history.ts:31-45`) — no duplicated scoring logic.

**Verified good:**
- No duplicated tie-break/score logic between standings and pairing (`compute-stats` is shared).
- No hidden global state; every engine module is pure except deliberate mutation of the per-call `EnginePlayer` copies.
- Registry dispatch is a pure lookup with a safe fallback (`index.ts:22-24`).

**Hidden coupling / inconsistency found:**
- `PlaceholderProvider.systems` still advertises `"round_robin"` (`placeholder-provider.ts:17`) although the registry never routes round robin to it — stale metadata.
- `EnginePlayer` objects are mutated in place (`bsn`, `floatHistory`, `isMovedDown`) during a `generate()` call. Callers that reuse the same candidate array across two `generate()` calls would observe mutated float history. The one production caller builds candidates fresh each time, so this is latent, not live.
- `dutch/validation.ts` (`validatePairings`) is **test-only**. It is never called from `generateRound`; the production guard is the much weaker `validatePairingSet` (`rounds.schema.ts:152-183`).

---

## 2. Provider architecture

| Provider | Status | Engine |
|---|---|---|
| `dutch_swiss` | Implemented | `lib/pairing/dutch/*` — FIDE C.04.3 Dutch port with documented deviations (ADR-0011) |
| `round_robin` | Implemented, capped at 3–16 players | Hardcoded Berger tables |
| `manual` | Placeholder provider | Deterministic top-half/bottom-half stand-in |
| unknown system id | Silently falls back to `PlaceholderProvider` | — |

### Placeholder providers present
- `PlaceholderProvider` (`placeholder-provider.ts`) — real, registered for `manual`, and the fallback for any unrecognised `pairing_system` string. It reads neither colour history nor float history; colour is decided by board parity (`line 47`).
- Playoff providers `double_elimination`, `round_robin`, `armageddon` (`playoffs/playoff-providers.ts:35-55`) — capability-only stubs with `supportsAutomaticDraft: false`. Only `single_elimination` has a draw engine.

### Interface
`PairingProvider { id, systems, generate(request) }` (`types.ts:60-63`) is provider-agnostic; Swiss-specific fields (`float_history`, `is_active`) are optional additive extras. No leakage of provider identity to the UI.

---

## 3. FIDE compliance checklist — Dutch Swiss

| Rule | Status | Evidence |
|---|---|---|
| Score groups (Art. 1.2, 4.1) | **Implemented** | `score-groups.ts:8-21`; sort by score desc then pairing number (`types.ts:73-75`) |
| Bracket sequence numbers (Art. 4.1) | **Implemented** | `ensureBsnAssignments` / `assignBracketBsns` (`score-groups.ts:23-34`) |
| Homogeneous brackets | **Implemented** | `processHomogeneousBracket` (`brackets.ts:88-173`), S1/S2 split at `floor(n/2)` |
| Heterogeneous brackets / MDP handling | **Implemented** | `processHeterogeneousBracket` (`brackets.ts:209-…`), Limbo derived from *this-round* movers, correcting a reference defect (ADR-0011) |
| Downfloat propagation | **Implemented** | `engine.ts:156-178`, `recordDownfloat` (`history.ts:83-86`) |
| Upfloat handling | **Partially implemented** | Upfloats occur only as a by-product of MDPs joining the next bracket. There is no explicit upfloat selection or upfloat-repetition criterion (C.19/C.20 equivalents for upfloaters are absent from `quality.ts`) |
| Float history across rounds | **Missing (broken wiring)** | `PairingCandidate.float_history` is never populated: `buildPairingCandidates` (`pairing-history.ts:47-62`) omits the field entirely, so `floatHistory` is always `[]` at engine entry. Criteria C.19/C.20 (`totalPreviousFloats`, `floatCountsSorted`, `quality.ts:93-95`) therefore always evaluate to zero and can never discriminate between configurations |
| Colour history | **Implemented** | Derived from persisted rounds (`pairing-history.ts:56-58`), byes excluded |
| Absolute colour preference (Art. 1.6.2.1) | **Implemented (detection)** | `colors.ts:107-112` |
| Strong colour preference (Art. 1.6.2.2) | **Implemented (detection)** | `colors.ts:115-119` |
| Colour allocation (Art. 5.2.1–5.2.5) | **Implemented** | `assignColorsFide` (`colors.ts:174-231`) implements all five sub-rules in order |
| Colour balancing as a hard constraint | **Partially implemented** | Colour violations are only a *scoring* term (`colorViolations`, `brackets.ts:54`) and a `narrowByMin` tie-break (`quality.ts:148-153`). Simulation of a 50-player / 9-round event produced 1 player with colour imbalance >1; 300 players produced 6 |
| C.11 — no three consecutive same colours | **Partially implemented** | Detected (`colors.ts:136-140`) and used as a tie-break (`quality.ts:145`), never enforced. Simulation: 1 violation at 16 players/7 rounds, 4 at 50, 20 at 101, 36 at 300 |
| C.1 — no repeated opponents | **Partially implemented** | Enforced in every configuration builder (`brackets.ts:48`, `history.ts:55`) plus a post-pass repair (`repairRepeatPairings`, `engine.ts:102-125`). **A 300-player / 9-round simulation still produced 1 rematch.** The repair is a single-swap heuristic and is not exhaustive |
| Bye allocation | **Implemented** (with a large-field hole, below) | `bye.ts:14-22`: active, not previously byed, lowest score → lowest rating → name |
| Bye value / point award | Handled outside the engine | `results` layer; not audited here |
| Late joins | **Partially implemented** | A player enrolled later simply appears with score 0 and no history; there is no half-point-bye or accelerated-entry concept. No `joined_round` field exists on `PairingCandidate` |
| Withdrawn players | **Implemented** | `is_active` filter at `engine.ts:192` plus `is_active = true` filter in the SQL select (`rounds.functions.ts:111`) |
| Transpositions (Art. 4.2) | **Implemented, bounded** | `generateS2Transpositions` (`transpositions.ts:544-552`): complete FIDE order for |S2| ≤ 6, heuristic set for ≤ 12, hard-limited set (≤ 20 candidates) above that |
| Exchanges (Art. 4.3) | **Partially implemented** | `generateResidentExchanges` (`transpositions.ts:555-…`) covers all single exchanges up to 8×8 and double exchanges only when both halves ≤ 4. Exchanges are skipped entirely for brackets > 16 players (`brackets.ts:142`) |
| Backtracking | **Partially implemented** | There is no true backtracking. The engine enumerates a bounded candidate-configuration set (10–50 per bracket, `brackets.ts:25-30`) and picks the best; if the best pairs < 75 % of `maxPairs` it falls to `greedyPairBracket` (`brackets.ts:169-172`). Once a bracket is committed, it is never revisited |
| Forbidden-pair detection | **Implemented for C.1/C.3 only** | `meetsAbsoluteCriteria` (`history.ts:48-67`). There is no arbiter-configurable forbidden-pairs list (e.g. same-federation/same-club avoidance) |
| Quality criteria C.6–C.21 | **Implemented (ordering), partially effective** | `applyQualityCriteria` (`quality.ts:125-165`) applies downfloaters → PSD → bye → repeat → 3-consecutive → absolute → strong → total floats → float distribution → mild colour. `byeViolation` and `repeatPairingViolations` are hardcoded to `0` (`quality.ts:60-61`), so two criteria are inert; the float criteria are inert because float history is never supplied |
| PSD (Art. 1.8) | **Implemented** | `computePsdList` (`quality.ts:38-47`) |
| Final score group handling | **Partially implemented** | The last bracket's leftovers go through `pairRemainingPlayers` (`engine.ts:180-182`) — a last-resort pass that may produce a rematch, subsequently patched by `repairRepeatPairings`. There is no dedicated collapse/PPB (Pairing-Point Bracket) treatment |
| Last-round behaviour (Art. 1.7, C.3 topscorers) | **Missing in production** | `isTopscorer` and the C.3 branch require `totalRounds` (`history.ts:37-65`), but **no caller ever passes it**: `brackets.ts:189` calls `meetsAbsoluteCriteria(p1, p2, previous, currentRound)` with `totalRounds` defaulting to `0`, and `createDutchSwissPairings` has no `totalRounds` parameter at all. The last-round rule is therefore dead code |
| Arbiter shortcut patterns (rounds 2 and 3) | **Implemented, non-FIDE** | `patterns.ts` hardcodes index patterns that only fire for exactly 8-player brackets (`patterns.ts:190`, `:236`). These are reference-parity artefacts, not FIDE rules |

### Critical defect — large odd fields lose a player

`engine.ts:195-197` short-circuits to `simplifiedPairings` **before** bye selection (`engine.ts:200-207`) whenever `activePlayers.length > 50 && currentRound > 5`. `simplifiedPairings` returns `byePlayer: null` and never handles an odd remainder.

Reproduced (read-only execution, 101 active players):

```
round=5  boards=51  bye=p100  covered=101/101
round=6  boards=50  bye=null  covered=100/101   ← p100 silently dropped
```

The server-side guard does not catch it: `validatePairingSet` (`rounds.schema.ts:152-183`) checks board uniqueness, enrolment, double-booking and bye shape, but **never checks that every eligible player is covered**. The test-only `validatePairings` does have an `unpaired_player` check (`validation.ts:375-383`) — it is simply not wired into the production path.

Consequence: in any Swiss event with >50 active players and an odd field, from round 6 onward one player is omitted from the round and receives neither a game nor a bye point.

---

## 4. FIDE compliance checklist — Round Robin

| Rule | Status | Evidence |
|---|---|---|
| Berger tables | **Implemented** | 13 hardcoded tables, sizes 3–4 … 15–16 (`berger.ts:14-524`) |
| Even player counts | **Implemented** | `selectBergerTable` (`berger.ts:531-544`) |
| Odd player counts / virtual bye | **Implemented** | Rounds up to the next even size, `byeSlot = playerCount` (`berger.ts:540-543`) |
| Virtual bye rotation | **Implemented** | Falls out of the table structure; `schedule.ts:38-42` maps the bye slot to the real sitting-out player each round |
| Colour alternation | **Implemented (by table data)** | Colours come from the `[white, black]` ordering baked into the tables; not computed |
| Double round robin | **Implemented (mechanism)** | `cycle = floor((round-1)/tableLength)` (`schedule.ts:30`), `reverseColours = cycle % 2 === 1` (`:32`) |
| Second-cycle colour reversal | **Implemented** | `schedule.ts:44` |
| Cycle ≥ 3 guard | **Missing** | Nothing caps `roundNumber`; cycle 2 silently reproduces cycle 0 verbatim. Whether tournament setup requests exactly `2 × (n-1)` rounds for a double RR is **Unable to verify from implementation** at the provider layer |
| Board numbering | **Implemented** | Sequential `index + 1`, bye last (`round-robin-provider.ts:28`, `:37`). Ordering is table-positional; there is no "seed 1 on board 1" guarantee |
| Seed ordering | **Implemented** | `orderCandidates`: seed → rating desc → name → id (`round-robin-provider.ts:54-61`) |
| Round numbering | **Implemented** | 1-indexed throughout, guarded (`schedule.ts:28`) |
| Field size > 16 | **Missing** | Hard throw: `"Round robin tournaments support 3-16 players, got 51"` (`berger.ts:535-539`). Reproduced by execution |
| Determinism | **Implemented** | Pure function of `(playerCount, roundNumber)` |

Exhaustive verification of every one of the 13 tables against the official FIDE Berger tables was not performed by hand; the round-robin parity test does verify the *invariants* (every pair meets once, colours within ±1, byes rotate) for n = 3…9, 11. Beyond that: *Unable to verify from implementation.*

---

## 5. Playoff audit

| Item | Status | Evidence |
|---|---|---|
| Bracket generation | **Implemented** | `bracket-builder.ts:84-157`, pure and deterministic, power-of-two sizing (`:38-42`) |
| Field size | 2–8 players only | `MIN/MAX` (`bracket-builder.ts:34-35`), thrown at `:88-92` |
| Qualification ordering | **Implemented** | `playoff-requirement.ts:139-282`, purposes `champion` / `qualifier` / `placement` / `custom`, consuming only Standings `rank` / `rank_group` / `is_rank_resolved` (ADR-0020) |
| Seeding | **Implemented** | `seedOrder` standard interleaved complement (`bracket-builder.ts:60-71`) |
| Bye handling | **Implemented** | Odd/non-power fields give top seeds byes and walk them into round 2 (`bracket-builder.ts:99-148`); byes are unplayable (`progress-playoff.ts:53-55, 87`) |
| Winner progression | **Implemented** | `applyResult` (`progress-playoff.ts:80-135`) incl. downstream invalidation on re-entry and draw→replay |
| Champion determination | **Implemented** | `finalMatch` / `bracketChampion` / `isBracketComplete` (`progress-playoff.ts:57-71`), persisted at `playoffs.functions.ts:111-121` |
| Final Results integration | **Implemented** | `final-results.helpers.ts:82-204` derives champion / runner-up / exit-round ranking; publication gated on completion and configuration review (`:107-121`) |
| Restart (`resetPlayoff`) | **Partially implemented** | `playoffs.functions.ts:157-181` → `rebuildBracket` (`playoffs.repo.ts:208-231`). Correct-looking, but **untested**, and it relies on a DB cascade from `playoff_rounds` → `playoff_matches` that was not confirmed in the migration — *Unable to verify from implementation* |
| Delete (`deletePlayoff`) | **Partially implemented** | `playoffs.functions.ts:201-213`; leaves tournament/results/standings untouched by design, relies on unverified cascades, **untested** |
| Formats other than single elimination | **Missing (by design)** | `double_elimination`, `round_robin`, `armageddon` are capability stubs with `supportsAutomaticDraft: false`; schema explicitly rejects `double_elimination` |
| Replay cap | **Missing** | Draws set `replayRequired`, but no `replay_count` limit or Armageddon escalation is enforced |

---

## 6. Correctness / determinism audit

Determinism is **Implemented and verified by execution**. Identical candidate input produced byte-identical proposals across repeated runs at n = 10, 50, 100, 300, 1000 for rounds 1, 3 and 6.

The only randomness in the engine is `randomSamplingTranspositions` (`transpositions.ts:454-472`), which uses a **fixed-seed** CPython-compatible Mersenne Twister (`new PyRandom(42 + s2.length)`, `py-random.ts`). It is deterministic, seeded solely by bracket size, and exists purely for byte-parity with the Python reference. There is no configurable randomness and no wall-clock/UUID input anywhere in the pairing path.

One ordering caveat: `groupPlayersByScore` uses a `Map` keyed by floating-point score. Half-point scores are exact in IEEE-754, so this is safe today; any future fractional tiebreak folded into `score` would risk key drift.

---

## 7. Performance audit

Measured by executing the shipped providers (single round, warm):

| Players | R1 | R3 | R6 | Notes |
|---|---|---|---|---|
| 10 | <1 ms | 1.7 ms | 1.7 ms | full FIDE path |
| 50 | 0.7 ms | 1.6 ms | 0.3 ms | full FIDE path |
| 100 | 0.1 ms | 0.4 ms | 0.8 ms | R6 uses the simplified path |
| 300 | 0.4 ms | 0.6 ms | 1.2 ms | R6 simplified |
| 1000 | 0.5 ms | 2.9 ms | 3.5 ms | R6 simplified |

Full-tournament simulations (9 rounds, 300 players) complete in well under a second. **Performance is not a risk.**

Complexity:
- Bracket configuration search is bounded to 10–50 configurations (`brackets.ts:25-30`), so per-bracket cost is O(configs × bracketSize) — effectively linear.
- The one super-polynomial construct, `permutations()` (`transpositions.ts:347-368`), is gated to |S2| ≤ 6 → at most 720 permutations. Safe.
- `repairRepeatPairings` is O(pairings²) — 250 000 iterations worst case at 1000 players, negligible.
- `buildPreviousMatches` is O(players × rounds).

**The real bottleneck is not speed, it is quality.** The `>50 players && round > 5` cut-over to `simplifiedPairings` (`engine.ts:195`) is a *quality* cliff, not a performance necessity: the measurements above show the full FIDE path is fast enough at 1000 players. Above that threshold the engine stops being FIDE Dutch and becomes a greedy adjacent-pair matcher with no bracket theory, no quality criteria and no bye handling.

---

## 8. Regression test coverage

### Covered

**Dutch Swiss**
- `tests/pairing/dutch-modules.test.ts` — unit coverage of score groups, BSNs, opponent compatibility, downfloat recording, absolute colour preference, `assignColorsFide`, bye selection/eligibility, and `validatePairings` error/warning classification.
- `tests/pairing/dutch-swiss-parity.test.ts` — 10 golden cases in `tests/pairing/fixtures/dutch-swiss-fixtures.json` (`even-8-r5`, `odd-9-r5`, `even-12-r6`, `odd-15-r5`, `even-16-r7`, `withdrawals-14-r5`, `flat-ratings-10-r5`, `small-4-r3`, `small-5-r4`, `large-24-r6`), asserting board-by-board equality with the reference engine plus zero validation errors.
- `tests/pairing/dutch-swiss-history.test.ts` — simulated 4–9 player, 3–7 round events asserting no rematches, changing pairings, full coverage, one bye max per player, colour balance within ±2, consecutive board numbers.

**Round Robin**
- `tests/pairing/round-robin-parity.test.ts` — provider resolution; for n = 3,4,5,6,7,8,9,11 over a full cycle: correct cycle length, every pair meets exactly once, one game or bye per player per round, bye rotation without repeats, colour balance ±1; double round robin at n = 6 with reversed colours; guardrail throws outside 3–16.

**Playoffs**
- `tests/playoffs/playoffs.test.ts` — bracket sizing, seed order, round labels, 2/4/6/8-player builds, determinism, invalid input rejection, full progression suite (advance, draw/replay, champion, downstream invalidation, clear, round status), bundle mapper, bracket/summary reports, Zod schemas, and a migration RLS/grants text contract.
- `tests/playoffs/playoff-configuration.test.ts` — provider registry, capacity filtering, `validatePlayoffConfiguration` valid/invalid/no-draft-engine cases.
- `tests/playoffs/playoff-requirement.test.ts` — champion/qualifier/placement evaluation, running-tournament no-op, determinism, configuration-review statuses.

### NOT covered

1. **The `simplifiedPairings` large-field path** (`engine.ts:195-197`). Largest fixture is 24 players; the history simulation caps at 9. The player-dropping defect in §3 exists entirely inside this untested branch.
2. **Coverage invariant in production** — no test asserts that `generateRound` output includes every eligible player.
3. **`repairRepeatPairings`** — no direct test; only incidentally exercised.
4. **`patterns.ts`** (`tryCrossBracketPattern`, `tryRound3Pattern`) — no dedicated unit test.
5. **`applyQualityCriteria`** in isolation — the C.6–C.21 ordering is never asserted against constructed configurations.
6. **Float-history criteria** — no test would have caught that `float_history` is never populated.
7. **Last-round / topscorer rule** — `isTopscorer` and the C.3 branch have no test, which is why the missing `totalRounds` wiring went unnoticed.
8. **C.11 (three consecutive colours)** and colour imbalance > 1 — never asserted as invariants over a simulated event.
9. **Late joins, re-entries, mid-event withdrawal** — no test builds a player who enters after round 1.
10. **Forfeits folded into pairing history** — `results.test.ts` tests result *validation* only, never that `buildPairingCandidates` handles forfeit codes correctly.
11. **Brackets > 16 players** — the exchange-skip branch (`brackets.ts:142`) and `limitedTranspositions` are never explicitly forced.
12. **Odd-count double round robin** — the double-RR test uses n = 6 (even).
13. **Berger table data** — never diffed against official FIDE tables; only invariants are checked.
14. **`PlaceholderProvider.generate`** — never tested.
15. **Playoff server functions and repo** — `createPlayoff`, `recordPlayoffResult`, `resetPlayoff`, `deletePlayoff`, `startPlayoff`, `writeBracket`, `rebuildBracket`, `loadPlayoffBundle` all untested.
16. **Second consecutive drawn replay / replay cap.**
17. **Accelerated pairings** — not implemented, so not tested.

---

## 9. Professional comparison

Reference behaviour only; no conclusions about those products' internals beyond published behaviour.

| Capability | This engine | Vega / Swiss-Manager | bbpPairings / JaVaFo | Chess.com | Lichess Swiss |
|---|---|---|---|---|---|
| FIDE Dutch (C.04.3) | Approximation with bounded search | Full, FIDE-endorsed | Full, FIDE-endorsed reference implementations | Proprietary Swiss variant | Own Swiss, not FIDE-certified |
| Guaranteed optimal bracket | No — bounded enumeration + greedy fallback | Yes | Yes (JaVaFo is the FIDE arbitration reference) | n/a | No |
| Backtracking across brackets | Missing | Yes | Yes | n/a | n/a |
| Float-repetition criteria (C.19/C.20) | Coded but inert (no data) | Yes | Yes | n/a | Partial |
| Last-round topscorer rule (C.3) | Dead code | Yes | Yes | n/a | n/a |
| Accelerated pairings | Missing | Yes | Yes (JaVaFo: Baku acceleration) | Yes | Yes |
| Half-point / requested byes | Missing | Yes | Yes | Yes | Yes |
| Forbidden pairs (federation/club) | Missing | Yes | Yes (via forbidden-pairs input) | n/a | n/a |
| Round robin > 16 players | Missing (hard throw) | Yes | Yes | Yes | n/a |
| Deterministic re-run | Yes | Yes | Yes | Yes | Yes |
| TRF16 / FIDE report export | Unable to verify from implementation | Yes | Yes (TRF is the native I/O format) | n/a | n/a |
| Single-elim playoff tiebreak | Yes (2–8) | Partial | No | Yes | No |
| Live web standings/crosstable | Yes | Add-on | No | Yes | Yes |

**Intentional deviations** (documented in ADR-0011): the Limbo classification fix and `repairRepeatPairings` both *diverge from the Python reference in order to be more correct*, not less. These are defensible.

**Unintentional deviations**: the `>50 && round>5` simplified path, the missing `totalRounds` wiring, and the unpopulated `float_history` are not documented as deliberate FIDE deviations anywhere in the ADRs.

---

## 10. Technical debt

1. `float_history` plumbing is absent — three quality criteria are permanently inert.
2. `totalRounds` is not threaded from the tournament into the engine — C.3 and Art. 1.7 are unreachable.
3. `quality.ts:60-61` hardcodes `byeViolation = 0` and `repeatPairingViolations = 0` — two more inert criteria.
4. Two validators exist for the same concern; the stronger one (`dutch/validation.ts`) is test-only while the weaker one runs in production.
5. `patterns.ts` hardcodes 8-player index patterns copied from the reference — magic numbers with no FIDE citation.
6. `PlaceholderProvider.systems` lists `round_robin` — stale.
7. Round-robin field size hard-capped at 16 by table availability rather than by algorithm.
8. Playoff repo/server-function layer is entirely untested; delete/reset semantics depend on unverified DB cascades.
9. `EnginePlayer` in-place mutation makes providers non-reentrant over a shared candidate array.

---

## 11. Risks

| # | Risk | Severity | Basis |
|---|---|---|---|
| R1 | A player is silently omitted from a round (no game, no bye) in Swiss events >50 players from round 6 | **Critical** | Reproduced by execution; passes all production validation |
| R2 | Rematches can reach production | **High** | 1 rematch in a 300-player / 9-round simulation |
| R3 | Above 50 players the tournament is no longer FIDE Dutch at all | **High** | `engine.ts:195` |
| R4 | Last-round colour rule never applied | **High** | `totalRounds` never passed; affects title/prize-deciding rounds |
| R5 | C.11 (three same colours running) routinely violated | **Medium** | 4/20/36 violations at 50/101/300 players |
| R6 | Float-repetition fairness criteria inert | **Medium** | `float_history` never populated |
| R7 | Round robin unusable above 16 players | **Medium** | Hard throw |
| R8 | Playoff reset/delete may orphan rows if cascades are absent | **Medium** | *Unable to verify from implementation* |
| R9 | Unknown `pairing_system` silently falls back to the placeholder instead of failing loudly | **Low** | `index.ts:23` |

---

## 12. Recommended future improvements

*(Recommendations only — nothing was implemented.)*

**Must fix before production use at scale**
1. Handle the odd remainder (bye) in `simplifiedPairings`, or move the bye selection above the short-circuit at `engine.ts:195`.
2. Add a coverage assertion to `validatePairingSet`: every eligible player appears exactly once, as a game or the bye.
3. Wire the production path through `dutch/validation.ts:validatePairings` and fail the round generation on `severity: "error"`.
4. Raise or remove the `>50 && round>5` threshold — the measurements show the full FIDE path handles 1000 players in ~4 ms.

**Correctness**
5. Thread `tournament.total_rounds` into `createDutchSwissPairings` so Art. 1.7 / C.3 become live.
6. Populate `float_history` in `buildPairingCandidates` from the persisted round history.
7. Compute `byeViolation` and `repeatPairingViolations` in `computeQualityMetrics` instead of hardcoding zero.
8. Make C.11 and absolute colour preference hard constraints in configuration acceptance, not just tie-breaks.
9. Replace the bounded-enumeration + greedy fallback with a weighted maximum matching (blossom) per bracket, keeping the FIDE criteria as edge weights — this removes the rematch and unpaired-player failure classes structurally.

**Coverage**
10. Add golden fixtures for 60+ player, round 6+ events; for last-round scenarios; for late joins and withdrawals.
11. Add property-based invariant tests over simulated events: zero rematches, zero uncovered players, no colour imbalance > 1, no three-in-a-row.
12. Add integration tests for `resetPlayoff` / `deletePlayoff` and verify the migration cascades.
13. Diff the 13 Berger tables against the official FIDE tables in a test.

**Feature parity**
14. Accelerated pairings, requested/half-point byes, forbidden-pair lists, round robin beyond 16 players, TRF16 export.

---

## 13. Production readiness score

| Area | Score | Rationale |
|---|---|---|
| Architecture & separation of concerns | **9 / 10** | Clean provider boundary, derived-never-stored inputs, no duplicated scoring logic |
| Determinism | **10 / 10** | Verified byte-identical across all tested sizes; the only RNG is fixed-seed |
| Performance | **9 / 10** | Sub-5 ms at 1000 players; no algorithmic bottleneck |
| Dutch Swiss FIDE compliance | **5 / 10** | Correct for small/medium fields; three inert criteria, dead last-round rule, quality cliff above 50 players |
| Dutch Swiss correctness at scale | **3 / 10** | Reproducible player-drop defect; rematch observed at 300 players |
| Round Robin | **8 / 10** | Correct and well tested within its 3–16 range; the cap is a real functional limit |
| Playoffs | **7 / 10** | Solid pure logic and good unit coverage; server/repo layer and reset/delete untested |
| Test coverage | **6 / 10** | Strong on small fields and pure modules; blind to every large-field and last-round path |
| Observability / guardrails | **4 / 10** | The stronger validator is test-only; production validation cannot detect a missing player |

**Overall: 6.4 / 10 — Not production-ready for FIDE-rated or large (>50 player) Swiss events.**

Suitable today for club and small-to-medium Swiss events (≤ 50 players), round robins of 3–16 players, and single-elimination tiebreak playoffs of 2–8 players. Items 1–4 in §12 are the minimum to lift the large-field restriction; items 5–9 are the minimum for a credible FIDE-compliance claim.

---

## 14. Explicitly unverified

- Whether the playoff migration declares `ON DELETE CASCADE` for `playoff_matches.playoff_round_id` and `playoff_rounds.playoff_id` — **Unable to verify from implementation.**
- Whether all 13 Berger tables match the official FIDE tables entry-for-entry — **Unable to verify from implementation.**
- Whether tournament setup requests exactly `2 × (n-1)` rounds for a double round robin — not determined at the provider layer; **Unable to verify from implementation.**
- Whether any TRF16 / FIDE report export exists — **Unable to verify from implementation.**
- Whether `resetPlayoff` / `deletePlayoff` are covered by an e2e suite outside `tests/` — **Unable to verify from implementation.**