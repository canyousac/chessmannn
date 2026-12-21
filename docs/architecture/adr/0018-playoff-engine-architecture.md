# 0018 — Playoff Engine Architecture

Status: accepted
Date: 2026-07-29
Phase: 14

## Context

Swiss tournaments regularly finish with two or more players level on points.
Today the title is decided by the configured tiebreak order (ADR-0013). Many
organizers instead want to play the tie off: a short knockout between the tied
players, often at faster time controls.

The main tournament is a closed, audited system: rounds, pairings, results and
the derived standings are the record of what happened. A playoff must never
rewrite that record.

## Decision

Introduce a **Playoff Engine** as an independent layer on top of a tournament.

```text
Event
 └── Tournament
      ├── Main Tournament   (Swiss / round robin — unchanged)
      └── Optional Playoff  (new, independent)
```

1. **Separate tables, no coupling.** `playoffs`, `playoff_players`,
   `playoff_rounds` and `playoff_matches` are new tables. No existing table,
   column, policy or grant is modified — the migration is purely additive.
2. **Playoff results never touch tournament data.** Playoff games are not
   written to `rounds` / `pairings` / `results`, are not counted in Swiss
   scores, and do not enter any tiebreak. Standings stay derived from the main
   tournament's raw facts (ADR-0003, ADR-0013).
3. **Optional by construction.** A tournament without a playoff row behaves
   exactly as before; the public page hides the Playoff tab entirely.
4. **Created only after the main tournament is finished.** A playoff resolves
   what the Swiss left open, so `tournaments.status` must be `finished`.
5. **`purpose` from the start.** `playoffs.purpose` is an enum
   (`champion`, `qualifier`, `placement`, `custom`) with a unique constraint on
   `(tournament_id, purpose)`. Phase 14 UI drives `champion`, but qualifier and
   placement brackets need no schema change later.
6. **Type is an enum, the engine is pluggable.** `playoff_type` already lists
   `single_elimination`, `double_elimination`, `round_robin` and `armageddon`;
   only `single_elimination` is implemented in Phase 14 (the create schema
   rejects the rest), mirroring the pairing-provider approach of ADR-0010.
7. **Deterministic pure bracket builder.** `bracket-builder.ts` produces the
   whole bracket from a player count: standard seed order
   (`[1,8,4,5,2,7,3,6]` for eight slots) so top seeds only meet in the final,
   higher seed takes white, and missing seeds become byes that walk the top
   seeds into round two. Same input → same bracket, always.
8. **Progression is pure and local.** `progress-playoff.ts` takes the match
   list and a result and returns patches for the recorded match plus the single
   downstream slot the winner advances into. Nothing else is rewritten.
9. **Draws do not advance anyone.** A drawn match is stored with
   `winner_player_id = null` and `replay_count + 1`; the organizer replays it
   (blitz / armageddon game) until the result is decisive. Chess-legal, and the
   bracket stays honest.
10. **Champion is a fact, not a computation.** When the final resolves, the
    winner is written to `playoffs.champion_player_id` and the status becomes
    `completed`. Clearing the final result reopens the playoff. Round status is
    derived from its matches, never stored ahead of the facts.
11. **Reads are read-through bundles.** `getPlayoff` (authenticated) and
    `getPublicPlayoff` (anon, via the existing
    `public_tournament_players` SECURITY DEFINER helper for names) each return
    one `PlayoffBundle`, matching the single-snapshot approach of ADR-0014.
12. **Same report pipeline.** `playoff-reports.ts` emits the existing
    `ReportTable` model, so bracket and champion summary render, print and
    export through the components already in place (ADR-0014).

## Consequences

- Deleting a playoff (or the whole tournament) leaves the Swiss record intact;
  cascade deletes only remove playoff rows.
- Restarting a bracket discards playoff results only, and reseeds from the
  stored `playoff_players` seeds.
- Because playoff scores are excluded from standings by design, a report that
  wants to show "champion" must read the playoff summary explicitly rather than
  inferring it from the standings table.
- Adding double elimination, round robin or armageddon later means a new
  bracket builder plus a progression strategy; the tables, RLS policies, reads
  and UI stay as they are.

## Alternatives rejected

- **Extra Swiss rounds flagged as playoff rounds.** Reuses pairing code but
  pollutes `rounds`/`results`, corrupts standings and tiebreaks, and makes
  "what actually happened in the Swiss" unanswerable.
- **A `playoff_score` column on `tournament_players`.** Same coupling problem,
  and it invites playoff points into tiebreak math.
- **Deciding ties purely by tiebreaks.** Already supported; the whole point of
  Phase 14 is that some organizers must play the tie off.
