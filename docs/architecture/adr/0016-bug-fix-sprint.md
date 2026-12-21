# ADR-0016 — Bug Fix Sprint (pre-Phase 12)

Status: Accepted
Date: 2026-07-29
Phase: 11.x (maintenance)

## Context

Five usability/workflow defects were reported before Phase 12. None of them
justified changing the Pairing, Results, or Standings engines.

## Decision

1. **Player deletion vs. archiving.** `deletePlayer` now counts references in
   `pairings`, `tournament_players`, and `player_round_state`. Zero references
   → hard delete. Otherwise the call fails with a message that offers
   archiving. Archiving is a new nullable `players.archived_at` column
   (migration `20260729001400_player_archive.sql`); archived players are
   hidden from the default roster listing and can be restored. Rules live in
   the pure module `src/services/player/player-references.ts`.

2. **Player Lists membership.** The list detail page sent `{ id }` where
   `membershipSchema` requires `{ player_list_id }`, so every add/remove
   failed validation. Fixed at the call site; a regression test pins the
   payload shape.

3. **Result corrections.** `unlockResults` (in `completion.functions.ts`,
   re-exported from `rounds.functions.ts`) reopens a `completed` round back to
   `in_progress`, clears `completed_at`, rolls `tournaments.current_round`
   back by one, and refuses when a later round already exists. Every unlock is
   written to `history_log` via `log_history_event` as
   `round_results_unlocked`.

4. **CSV import club resolution.** The `club` column is now carried through
   the parser as `club_name`, and `bulkCreatePlayers` resolves it
   case-insensitively against organization clubs, creating missing clubs in a
   single insert before writing players.

5. **Result entry performance.** `recordResult` is applied optimistically to
   the `["rounds", tournamentId]` cache via the pure
   `applyOptimisticResult(...)` helper (rollback on error, refetch on settle),
   and the pairings table supports keyboard entry (`1/W`, `2/D/=`, `3/B`) with
   `↑`/`↓` board navigation and auto-advance.

## Consequences

- One additive migration; no changes to enums, policies, or existing columns.
  `listPlayers` degrades gracefully if the migration has not been applied yet.
- Engine architecture (ADR-0011, 0012, 0013) is untouched.
- Regression coverage lives in `tests/bugfix/bugfix-sprint.test.ts`;
  `bun run test` now runs the suite.
