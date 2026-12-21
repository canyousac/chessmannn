# ADR-0019: Final Results Architecture (Derived Playoff Placings)

Date: 2026-07-30
Status: Accepted
Related: ADR-0003 (no stored standings), ADR-0013 (derived standings engine),
ADR-0018 (playoff engine).

## Context

Phase 14 added an optional playoff that decides the title when players finish
level. The playoff never touches the Swiss / Round Robin data, so the question
"who actually won the tournament?" had two possible answers: the standings
leader and the playoff champion.

Phase 14.1 needs an official finishing order that reconciles both, without
rewriting a single stored fact.

## Decision

1. **Final Results are derived, never persisted.** No table, no migration, no
   cached column. They are computed on read from two immutable inputs: the
   standings (already derived per ADR-0003/0013) and the playoff bracket.

2. **Standings stay immutable.** The Swiss / Round Robin standings remain the
   official standings of the tournament phase. Playoff outcomes never alter
   scores, tiebreaks or rank in that view; the standings view only gains an
   explanatory banner.

3. **Presentation-layer only.** `src/services/final-results/` contains
   `final-results.types.ts`, `final-results.helpers.ts` (pure engine),
   `final-results.schema.ts`, `final-results.repo.ts` (read-only loaders) and
   `final-results.functions.ts` (thin server-function wrapper). The pairing,
   results, standings, tiebreak and playoff engines are untouched.

4. **Ranking rules.**
   - Champion (winner of the final) is rank 1; the loser of the final is rank 2.
   - Every other playoff participant is ordered by the furthest playoff round
     they reached — a bye counts as reaching that round.
   - Players eliminated in the same round keep their standings order.
   - Non-qualifiers rank below every playoff participant, in standings order.
   - No third-place match exists in Phase 14.1, so semifinal losers are simply
     ordered by their standings rank.

5. **Three states.** `standings_only` (no playoff — Final Results equal the
   standings), `pending` (playoff exists but the final is undecided; no partial
   placings are ever shown), and `final`.

6. **Complexity is O(n + m)** — one pass over matches to compute reached
   rounds, one sort over players. The existing playoff bundle is reused, so no
   extra reads are introduced on pages that already load it.

## Consequences

- Correcting a playoff result or clearing a match instantly changes Final
  Results with no invalidation logic.
- The report/CSV pipeline (ADR-0014) gains `final-results` and
  `final-results-summary` tables with no changes to existing reports.
- Because the engine is pure, every ranking rule is unit-testable without a
  database.

## Future extensibility

- **Third-place match** — add an optional bronze bracket node; the engine only
  needs an override for the two semifinal losers.
- **Double elimination** — the exit-round tier becomes "elimination point in
  the losers' bracket"; the comparator shape is unchanged.
- **Round-robin playoff** — replace the tier with the mini-tournament score and
  fall back to standings order.
- **Qualification playoffs** — `playoffs.purpose = "qualifier"` can produce a
  qualified/not-qualified flag instead of ranks 1 and 2.

## Alternatives considered

- **Rewriting standings after a playoff.** Rejected: destroys the record of the
  Swiss phase and breaks ADR-0003.
- **Persisting a `final_results` table.** Rejected: needs invalidation on every
  playoff edit and adds a migration for data that is a pure function of
  existing rows.
