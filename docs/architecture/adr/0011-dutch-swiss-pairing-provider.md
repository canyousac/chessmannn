# 11. Dutch Swiss pairing provider

Date: 2026-02-17

Status: Accepted

## Context

Phase 7 shipped the round workflow behind a `PairingProvider` interface with a
placeholder implementation (ADR-0010). Phase 8 must supply real FIDE Dutch Swiss
pairings with feature parity to the open-source `gambit-pairing-main` Python
project, which is the functional specification only — its architecture is not
adopted.

The reference engine is a single ~3.2k-line module with UI coupling, global
state, and randomness. We need pure, independently testable modules, and we need
a way to prove parity rather than assert it.

## Decision

1. Implement `DutchSwissProvider` (`src/lib/pairing/dutch-swiss-provider.ts`) as
   an adapter over a new pure engine in `src/lib/pairing/dutch/`. The
   `PairingProvider` interface is unchanged; the UI and round services are
   untouched and still cannot tell which provider produced a pairing set.
2. Decompose the reference logic into single-responsibility modules: types,
   score groups, opponent history, colours, byes, transpositions, quality
   criteria, brackets, patterns, orchestrator, validation.
3. Reproduce the reference's randomised transposition sampling with a
   CPython-compatible MT19937 (`dutch/py-random.ts`) so output is deterministic
   and byte-comparable with the Python engine.
4. Prove parity with fixtures: the reference engine is run headlessly over 10
   representative tournaments (51 rounds — even/odd fields, withdrawals, flat
   ratings, long events) and its output is committed to
   `tests/pairing/fixtures/dutch-swiss-fixtures.json`. The suite asserts exact
   pairing and bye equality per round.
5. Validation returns issues with a `severity`. Absolute FIDE violations are
   `error` and must never occur; colour-preference conflicts (relative criterion
   C4) are `warning`, since they are unavoidable in small constrained fields.
   Parity tests require zero `error` issues on every fixture round.
6. Where the reference is genuinely defective, fix the reference first,
   regenerate fixtures, and apply the identical fix to the port. Parity is
   maintained against a corrected specification, never against known-broken
   output.

## Reference defects corrected

- **Limbo double-append**: heterogeneous bracket processing returned Limbo
  players in addition to an `unpaired` list that already contained them,
  duplicating players into the next bracket and producing self-pairs.
- **Sticky moved-down flag**: MDP count used an "ever floated" player flag, so
  residents of the current bracket were mis-classified as Limbo and duplicated.
  MDPs are now the players moved down into the bracket in the current round.
- **Dropped players and forced rematches**: the greedy fallback discarded a
  player with no legal opponent (silently removing them from the round), and the
  last-resort remainder pairing accepted a rematch without first looking for a
  fresh opponent. Unpairable players now float, remainder pairing prefers unmet
  opponents, and a final repair pass swaps opponents between boards to eliminate
  a rematch that would otherwise be forced.

## Consequences

- Round Management, services, and the database are unchanged; swapping providers
  remains a configuration concern (`tournaments.pairing_system`).
- The placeholder provider is retained for tests and as a fallback.
- Fixtures are the regression contract: any future engine change must either
  keep them green or ship regenerated fixtures with a justification here.
- Our engine intentionally diverges from unpatched upstream output in the three
  cases above; upstream output in those cases is invalid, not canonical.
