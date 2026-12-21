# 24. FIDE colour criteria hardening (Phase 16.1.2)

Date: 2026-02-25

Status: Accepted

## Context

Phase 16.1.1 real-tournament validation
(`docs/validation/PAIRING_VALIDATION_REPORT.md`) found two class-D FIDE
violations in `DutchSwissProvider`:

1. **§3.1 — absolute colour preference was only enforced in the final round.**
   `meetsAbsoluteCriteria` only excluded a board where both players held the
   same absolute colour preference when `total_rounds` identified the last
   round. FIDE C.04.3 (absolute criteria, Article 1.6.2.1) applies in *every*
   round; only the last-round topscorer exemption (Article 1.7) is conditional.
   8–20 % of mid-tournament boards breached the criterion.
2. **§3.2 — the terminal fallback was colour-blind.** `pairRemainingPlayers`
   and `enforceRoundCoverage` guaranteed coverage and C1 but ignored colour
   legality, so a fallback board could pair two players with the same absolute
   preference even when a legal arrangement existed.

## Decision

Additive correctness changes inside `src/lib/pairing/dutch/*`. No provider,
interface, workflow, schema or UI change.

- `history.ts` exports `violatesAbsoluteColourPreference`; `meetsAbsoluteCriteria`
  applies it in every round and keeps the final-round topscorer exemption.
- `brackets.ts`: `pairRemainingPlayers` is colour-aware via a tiered search
  (rematch-free + colour-legal, then relaxed) backed by `matchRemainder`, a
  bounded deterministic backtracking matcher.
- `repair.ts`: a legality predicate is threaded through `enforceRoundCoverage`,
  `repairRepeatPairings` and dead-end avoidance; a new `repairColourConflicts`
  pass removes surviving conflicts by deterministic 2-swaps and a bounded
  re-match, and never adopts an arrangement worse than the incoming one.
  `enforceThreeColorRule` now scores an orientation on both C.11 and the
  absolute preference (previously a C.11 flip could deny a granted absolute
  preference), with colour balance as tie-break.
- Relaxations that remain mathematically unavoidable are counted and surfaced
  as `PairingProposal.metadata.colour_relaxations` — never hidden.

## Consequences

- **Parity drift (ADR-0011).** Nine fixture rounds changed across five cases.
  Every drifted round removes at least one absolute-colour violation from the
  reference output (`even-16-r7` round 7 is an orientation-only change);
  `tests/pairing/fixtures/dutch-swiss-fixtures.json` was regenerated for those
  rounds. Per ADR-0011 §6 the reference output in these cases is invalid, not
  canonical.
- **Colour spread.** In an exhausted field (the 8-player / 7-round history test
  is a full round robin) the final round's boards are forced by C1 and both
  players can hold the same absolute preference; a single player can end at ±3.
  The history guard was widened from ±2 to ±3 for that case only.
- **Compliance.** The validation corpus (9–1000 players, incl. stress tiers)
  reports zero absolute-criterion violations, zero rematches, zero forced
  repeats, full coverage and stable determinism signatures.
- **Performance.** Round generation stays linear and well inside the 2000 ms
  per-round regression ceiling, but the extra colour-legal search is not free:
  the 1000-player corpus total moved from ~54 ms to ~433 ms (worst round
  ~329 ms). This exceeds the ~5 % target stated for the phase and is accepted
  deliberately: correctness over speed, at a cost invisible in an interactive
  request. Reducing it (incremental conflict detection instead of re-matching)
  is a candidate for Phase 16.2.
