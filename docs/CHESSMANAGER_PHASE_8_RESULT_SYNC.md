# Phase 8 — Completed-Game Result Synchronization

Status: implemented. Automated checks pass. Not yet verified live.

## Endpoints (verified against lichess-org/api spec v2.0.162)
| Purpose | Endpoint | Notes |
|---|---|---|
| Status | `GET /api/tournament/{id}` / `GET /api/swiss/{id}` | Arena `isStarted`/`isFinished`; Swiss `status` |
| Games | `GET /api/tournament/{id}/games` / `GET /api/swiss/{id}/games` | NDJSON GameJson. Arena newest-first, Swiss oldest-first. Finished-only is **not** promised, so `created`/`started` are stored as `pending` |
| Refresh | `POST /api/games/export/_ids` | Up to 300 ids; re-reads games first seen unfinished |
| Standings | `GET /api/tournament/{id}/results` / `GET /api/swiss/{id}/results` | Usernames only. Arena `score` int; Swiss `points`, `tieBreak`, `absent`. May be inconsistent while running, so the final snapshot is taken after the tournament finishes |

All four are `security: []` (public). No player token is used. Anonymous export is throttled to 20 games/s.

## Outcome mapping (Lichess-only)
`winner` present gives that colour. `aborted`/`noStart`/`unknownFinish` without a winner give void. `created`/`started` give pending. Anything else without a winner is a draw.

## Components
- Migration `db/migrations/20260883000000_online_result_sync.sql`: `online_tournament_games` (unique `lichess_game_id`), `online_tournament_standings` (snapshot), integration columns `last_synced_at`, `last_sync_error`, `sync_lock_until`, `results_final`, and the `claim_online_sync_lease()` function (service_role only). Read RLS uses `can_read_tournament`. There are no browser write policies.
- `src/lib/online/result-sync.ts`: pure parsing and mapping.
- `src/services/online/resultSync.server.ts`: `syncIntegration()` with the lease, a serialized request queue, a 60 s back-off after a 429, a time budget, an early stop during a running Arena (after 100 known games in a row), and a resumable per-player (`?player=`) final reconciliation followed by `results_final`.
- `src/routes/api/public/online-sync.ts`: protected sync endpoint for a scheduler (currently not scheduled), `Authorization: Bearer $CRON_SECRET`, constant-time compare.
- `src/services/online/resultSync.functions.ts`: `getOnlineResults`, `requestOnlineSync` (skipped if synced in the last 60 s).
- `src/components/online/OnlineResultsPanel.tsx`: shown on the online lobby page. It sends one refresh request on open and has a manual Refresh button. There is no polling.
- `vercel.json`: no cron configured (see Scheduling).

## Operator steps
1. Apply the migration to the Supabase project.
2. Optional: set `CRON_SECRET` (16+ characters) only if an external scheduler will call the endpoint.

## Scheduling (Vercel Hobby)
- Vercel Hobby does not provide the required high-frequency cron cadence (`*/2 * * * *` is rejected), so the cron entry was removed from `vercel.json`.
- Periodic centralized synchronization is therefore deferred.
- On-demand synchronization remains available and is the primary trigger: opening the online tournament/lobby, viewing results/standings, the game-finished hint, and final tournament synchronization. No browser polling is used.
- Results are still recovered from Lichess: synchronization is idempotent (unique `lichess_game_id`) and re-exports completed games, so any sync after a gap catches up fully.
- A future external scheduler or suitable hosting plan can call `GET/POST /api/public/online-sync` with `Authorization: Bearer $CRON_SECRET` without redesigning result synchronization.

## Unchanged
Offline rounds/pairings/results/tiebreaks, the Board stream relay, the move RPC, Phase 7 UI, Arena pairing renewal, and OAuth/token storage.

## Known limits
- No periodic sync: if nobody opens the tournament, results/standings are refreshed only on the next access or final sync.
- During a running Arena, a long game created well before the newest 100 known games may appear only at final reconciliation. Standings are always Lichess's own.
- Live two-player verification: NOT VERIFIED.
