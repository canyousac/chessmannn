# 23. Dutch Swiss hardening (Phase 16.1)

Date: 2026-02-24

Status: Accepted

## Context

The Phase 16.0 audit (`docs/audits/PAIRING_ENGINE_AUDIT.md`) found correctness
defects in `DutchSwissProvider` that no test covered:

- The simplified large-field path (>50 active players from round 6) ran before
  bye selection and never selected a bye, silently dropping one player from
  every odd-field round.
- Rematch repair was a single non-exhaustive 2-swap heuristic, so rematches
  survived in large simulations without any signal to the caller.
- `float_history` was never populated by the caller, leaving the FIDE quality
  criteria for downfloats (C.19/C.20) inert.
- `total_rounds` was never supplied, making the last-round absolute criterion
  C3 dead code.
- C.11 (three identical colours in a row) was only a tie-break score.
- The production validator accepted an incomplete round.

ADR-0022 deferred bbpPairings, so the internal engine stays the default and had
to be hardened in place.

## Decision

1. **Engine order.** The bye is selected before any pairing path runs. Round 1,
   the bracket path and the simplified large-field path all receive an even
   field, so odd fields always produce exactly one bye.
2. **Post-passes in `dutch/repair.ts`.** Every round now goes through four
   deterministic passes: coverage, rematch repair, one-round dead-end
   avoidance, and C.11 enforcement. Bracket logic is untouched, so ADR-0011
   parity fixtures stay green.
3. **Rematch repair is exhaustive.** A deterministic 2-swap to fixpoint,
   followed by bounded backtracking perfect matching over a widening pool
   around the conflicting boards. A surviving rematch is mathematically
   unavoidable and is reported in `PairingProposal.metadata.forced_repeats`
   with a reason — never hidden.
4. **Dead-end avoidance.** In fields small enough to enumerate (≤ 12), a round
   that leaves the next round unpairable is replaced by the closest
   rematch-free arrangement that keeps it pairable. C1 is absolute and outranks
   the quality criteria that would otherwise pick the stranding round.
5. **C.11 is a hard constraint.** Boards are flipped when the flipped
   orientation has fewer violations. Where both orientations violate it, the
   relaxation is counted in `metadata.relaxed_color_constraints`. Colour
   assignment never changes who plays whom.
6. **Float history is derived, not stored** (ADR-0003). `pairing-history.ts`
   computes, per round, whether a player faced an opponent with fewer points
   before that round, and passes the round numbers as `float_history`.
7. **C3 is activated.** `PairingRequest.total_rounds` carries the tournament's
   scheduled round count and is threaded through the bracket layer into
   `meetsAbsoluteCriteria`. Providers that do not need it ignore it.
8. **Validator.** `validatePairingSet` gains `requireFullCoverage`, enforced
   server-side on both generation and manual save: every active player seated
   exactly once, and a bye if and only if the field is odd.

## Consequences

- `PairingProvider` is unchanged; `total_rounds` and `metadata` are additive and
  optional. `DutchSwissProvider` remains the default and no UI changed.
- Activating float history changes output for small fields; ADR-0011 parity
  fixtures are unaffected because the fixture candidates carry no float history.
- `metadata` is server-side provenance only. Surfacing forced repeats or C.11
  relaxations in the UI is a separate, future decision.
- `scripts/pairing/differential-harness.ts` is a dev-only offline oracle against
  bbpPairings (ADR-0022); it is never imported by production code.
- Remaining gaps stay open: acceleration, and full FIDE-perfect optimality of
  bracket transposition search.