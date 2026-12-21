# Phase 9 — Full Online Tournament Workflow

Status: 9A–9E implemented. Automated checks pass. **9F (live two-player acceptance test) is NOT DONE and is the Phase 9 gate.**

## 9A — Tournament lifecycle
- When Lichess reports the tournament finished and the Phase 8 final reconciliation completes (`results_final`), `finishOnlineTournament()` sets `tournaments.status = 'finished'`.
- Scope: `mode = 'online'` and status in draft/registration/running only. The update is conditional, forward-only and idempotent. It never touches offline tournaments or finished/archived ones.
- Triggers: the end of `syncIntegration`, the already-final path, and `requestOnlineSync` on a final integration (heals a finish that didn't land earlier).
- A failure here never breaks result sync. `lifecycle.ts` (offline derivation) is unchanged.

## 9B — Player identity
- Standings and games resolve ChessManager display names **only** by exact Lichess user id. The id comes from a connected `player_lichess_accounts` row belonging to this tournament's online participants. Names are never matched.
- Display: linked players show "Name" over "username · Lichess". Everyone else shows "Lichess player" over "username · Not linked".
- Names are resolved server-side after RLS confirms the caller can read the tournament. No migration.

## 9C — Organizer participant lifecycle
- `getParticipantLifecycle` is organizer-only. It shows one row per roster player (linked through `tournament_participants.tournament_player_id`) plus invited/lobby players. Stages: Registered → Lichess connected → Eligible → Joined → Playing → Completed. The furthest stage reached is shown, and the stage is never guessed ahead of real data.
- Playing and games come from the Phase 8 cache. It makes no new Lichess requests and doesn't poll.

## 9D — Player lifecycle UX
Lobby states:
- Waiting for tournament
- Waiting for opponent (pairing)
- Game starting
- Waiting for your next game
- Tournament finished, with the final result (rank and score)

The results query is shared with the results panel, so there's no extra request.

## 9E — Supported configuration
Already conformant: presets are 10+5, 15+10, 25+0 and 30+20. 10+0 is not offered, and `describeTimeControlProblem` refuses any non-Board-API clock at selection and creation. Arena scheduling fields were not added.

## 9F — Acceptance gate (pending)
Two real ChessManager players, ChessManager only:

Arena pairing → game in ChessManager → finish → close both tabs → reopen (on-demand sync) → results and standings with names → tournament shows Finished.

## Unchanged
Board API relay, move RPC, pairing renewal, Phase 8 sync architecture (on-demand, no cron), OAuth/tokens, and offline rounds/pairings/results/lifecycle. No Swiss work was done, no distributed locking was added, and Phase 10 was not started.
