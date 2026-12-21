# Player withdrawal database protection and check-in review

Revision 3, 28 October 2026. **Not approved for production rollout.** No migration was applied to any Supabase database, no production data or live policy was changed, and nothing was deployed. All database evidence comes from the repository migrations, loaded into disposable local databases. Hosted parity is **not** certified.

## 1. Repository state

- The project was imported from an archive with no Git history, so no pre-withdrawal revision exists.
- The migration and rollback below are revision 3 at the same unapplied filenames. Revisions 1 and 2 were never applied anywhere.
- The check-in selection fix is unchanged and still verified (see section 6).

## 2. Removal-versus-write race (fixed)

### Root cause in revision 2
History writers took `FOR KEY SHARE` on the enrollment but never validated it.
- If the removal locked first, the writer waited, received no row once the removal committed, and inserted anyway. The result was history for a player who was no longer entered in the tournament.
- `FOR KEY SHARE` also did not serialise with withdrawal updates. A pairing could therefore be written into a round that a concurrent withdrawal was excluding.

### Revision 3 behaviour
`lock_tournament_history_enrollments()` runs BEFORE INSERT, and BEFORE UPDATE when a referenced player, round, tournament or playoff actually changes. It covers `pairings`, `rounds.bye_player_id`, `player_round_state`, `playoff_players` and `playoff_matches`.

1. It locks every referenced enrollment `FOR SHARE`, in sorted player order.
2. It then validates the locked, latest committed row:
   - If no enrollment exists, the write is refused with 23503, constraint `tournament_player_enrollment`, and the message "A player in this pairing is no longer entered in the tournament. Refresh the player list and pair again."
   - For pairings and byes only: if the player is inactive and the round is at or after `withdrawn_round` (or `withdrawn_round` is null), the write is refused with 23503, constraint `tournament_player_eligibility`, and the message "…has withdrawn from the tournament. Refresh the player list and pair again."
   - Round state and playoff rows require enrollment only, because they record past participation.

How each ordering now resolves:

| Ordering | Result |
|---|---|
| Writer commits first | Removal or identity change waits, then sees the history and is refused (`tournament_player_history`). |
| Removal commits first | The writer waits, re-reads, finds no enrollment, and is refused (`tournament_player_enrollment`). |
| Withdrawal commits first | A pairing or bye in the withdrawn round waits, then is refused (`tournament_player_eligibility`). |
| Pairing commits first | Withdrawal waits, then succeeds. The board stays, which matches the existing "regenerate / record result" UI flow. |
| Reinstatement | A reactivated player can be paired again. |

The app's own pairing generation and manual board editing already use only active entries (`validatePairingSet` with the `is_active` filter), so valid saves are unaffected. The pairing algorithm, scoring, standings and tie-breaks are untouched.

## 3. Registration lifecycle

### Paths traced
- `organizer_review_registration` deletes the enrollment for exits to rejected, cancelled, withdrawn or waitlisted.
- `organizer_soft_delete_registration` deletes the enrollment on soft delete.
- Both are latest-defined in `20260803000400` and not redefined later.
- No other SQL or app path deletes enrollments, apart from the Players panel `unenrollPlayer`, which already refuses players with history.
- Approval (`registration_apply_approval`) reuses an existing enrollment and does not reactivate it.

### Decision (included in the proposal)
- An entry **with history is withdrawn, not deleted**. This preserves standings, the cross-table and opponents' results, and the pairing engine still never sees the exited entrant (it uses only active entries).
- The new `release_tournament_enrollment(id)` runs as the caller, so existing RLS still decides who may act:
  1. It first tries the delete.
  2. Only if the history guard refuses (constraint `tournament_player_history`) does it set `is_active=false` and `withdrawn_round` from `tournament_player_withdrawal_round`, a SQL mirror of `planWithdrawal` in its acknowledged form.
  3. Any other error is re-raised.
- Withdrawal round:
  - No open round: last completed round + 1.
  - Open round where the player has no board: that round.
  - Open round where the player's board is decided, or the player has a bye: the next round.
  - Open round with an undecided board: that round. The pairing stays, and the arbiter regenerates or records the result, exactly as in the Players panel flow.
- A clean entry is still deleted and the registration link cleared, as before.
- **Audit:**
  - Review exits keep their existing status event and add an `enrollment_released` event with `{"outcome": …}`.
  - Soft delete keeps its single `deleted` event, now with `{"enrollment": "withdrawn"}` when applicable.
  - A withdrawn entry keeps its `tournament_player_id` link for traceability.
- **Impact:** the registration status changes now succeed for players with history. Previously they would have deleted the entry (current production) or failed outright (revision 2).
- **Unchanged and flagged for decision:** re-approving such a registration links the existing withdrawn entry but does not reinstate it. Reinstatement stays an explicit Players-panel action.

## 4. Migration and rollback review

- Forward: `db/migrations/20261111000000_tournament_player_history_delete_guard.sql`, a single transaction:
  - 6 functions
  - 12 triggers, including the delete guard, identity guard, and insert/update triggers on 5 history tables
  - the two registration RPCs redefined (bodies copied programmatically from `20260803000400`, changing only the enrollment release)
- History covered:
  - pairings, white or black (results hang off pairings)
  - round byes
  - round state as player or opponent
  - **playoff seeds** (new in revision 3)
  - playoff matches as white, black or winner
- Foreign keys: the enrollment has a cascading tournament FK. All history tables reference `players`, not the enrollment, which is why triggers are needed. Tournament, organization and section cascades are allowed by the parent-absence check; direct event deletion detaches sections.
- Rollback: `db/rollbacks/20261111000000_tournament_player_history_delete_guard_down.sql` drops the 12 triggers and 6 functions and restores both registration RPC bodies **verbatim**. It reshapes no data and touches no grants or RLS.
- Rollback limitations:
  - It cannot recover deleted records.
  - Entries withdrawn by registration exits while the guard was active stay withdrawn, and their history remains valid.
  - It restores the earlier deletion, identity and race exposure.

### Protection matrix
| Operation | Protected |
|---|---|
| Authenticated Data API delete / identity update | Yes |
| service_role (BYPASSRLS) | Yes: triggers still run |
| Registration review / soft delete | Yes: withdraws instead of deleting |
| Bulk delete of many entries | Yes: per row. One historical row aborts the whole statement |
| Bulk pairing insert | Yes: per row. One invalid row aborts the statement |
| Tournament / organization / section deletion | Allowed by design (cascade) |
| TRUNCATE, `session_replication_role=replica`, `ALTER TABLE … DISABLE TRIGGER`, deleting history before the entry, superuser / table owner | **Not prevented** |
| REPEATABLE READ / SERIALIZABLE deleters | Partially. The row lock still forces a wait, but a snapshot taken earlier does not see the writer's history. PostgREST and the app use READ COMMITTED |

## 5. Exact commands and outcomes (this environment)

| Command | Outcome |
|---|---|
| `bunx vitest run tests/tournaments/enrollment-delete-guard.test.ts` | **48/48 passed** (PGlite, real repository migrations and RPC bodies, auth/org stubs) |
| `bun ./db/tests/enrollment_guard_concurrency.verify.ts` | **28/28 checks passed** on a disposable local PostgreSQL 17.9 with real connections. Ordering is deterministic: the second transaction is confirmed blocked via `pg_stat_activity.wait_event_type = 'Lock'` before the first commits |
| `bunx vitest run tests/checkin tests/tournaments tests/standings tests/pairing tests/results tests/playoffs tests/players tests/public tests/final-results tests/interoperability tests/registration tests/events` | 187/195 files, **2056/2071 tests**. The 15 failures are all in `tests/events` (5 files) and `tests/registration` (3 files) and are the same tests that failed before this revision |
| `bunx vitest run` (full) | 393/409 files, **4679/4705**; 26 failed. The 24 failures from revision 2 are identical, plus 2 that timed out at 5000 ms under full-suite load (`tests/ads/approved-domains-db.test.ts`, `tests/results/round-auto-start.test.ts`); both **pass in isolation** (11/11) |
| `bunx tsgo --noEmit` | exit 0 |
| `bunx eslint .` | exit 0, 0 errors, 55 warnings (`react-refresh/only-export-components`) |
| `bun run build` (Lovable) | exit 0, preset `cloudflare-module` |
| Vercel simulation (see below) | exit 0, preset `vercel` |

Concurrency matrix (28 checks):
- For each of pairing, bye, round state, playoff seed and playoff match:
  - Writer first: removal waits and is refused, and the entry is kept.
  - Removal first: the write waits and is refused, with **0 orphan history rows**.
- Identity update with writer first: it waits and is refused.
- Withdrawal first: the pairing waits and is refused (eligibility).
- Pairing first: withdrawal waits, then succeeds.
- Registration release with writer first: it waits, then withdraws.
- **Controls:**
  - With no guard, a writer-first removal succeeds and orphans history.
  - With revision 2 behaviour (no writer validation), a removal-first write **succeeds and leaves 1 orphan row**. This proves the previously failing scenario, which now fails safely.

### Vercel build evidence
- There is no CI workflow in the repository, and this environment cannot run GitHub/Vercel CI.
- A CI-equivalent run was performed instead:
  1. A clean copy was made in `/tmp/vci`, excluding `node_modules`, `.git`, build output and `.env`.
  2. `bun install --frozen-lockfile` ran with all `LOVABLE_*` / `DEV_SERVER*` variables unset, which disables the sandbox preset override.
  3. `NITRO_PRESET=vercel VERCEL=1 bun run build` ran, matching `vercel.json`'s `buildCommand`.
- Result: exit 0, `preset: vercel`, `.vercel/output` (Build Output API v3) with `functions/__server.func` (Node.js 22).
- Rendering `/` through that function returned **HTTP 200** with title "ChessManager — Run tournaments, not spreadsheets".
- An actual Vercel or GitHub CI run remains **unverified**.

### Failure baseline
- There is no pre-change revision, so **no failure is labelled pre-existing**.
- The 24 functional failures predate revision 3 within this session (identical names in both full runs), touch no migration, test or withdrawal file, and are mostly source-text and markup assertions. Their origin is unverified.

## 6. Check-in fix

- `pruneSelection` reconciles against the full refreshed roster using check-in eligibility (`selectableIds`). `CheckInTable` only lets eligible rows be ticked.
- `tests/checkin` passed inside the core run. No change was made.

## 7. Hosted acceptance: blocked

The preview is connected to the production database, and no staging credentials were provided. No destructive UI checks were run.

Safe completion, on a disposable staging project only:
1. Apply the migration and confirm the 12 triggers and 6 functions exist and that owners can read every history table past RLS.
2. Run the rollback, confirm the RPC bodies are restored, then re-apply.
3. Enrol A/B/C and complete Round 1 with A–B 1-0. Snapshot standings and tie-breaks.
4. Remove A from the Players panel, via direct authenticated delete, and via service-role delete: all must be refused, with no change to the snapshot.
5. Withdraw A, pair Round 2: A must be absent.
6. Withdraw a player in an unpublished round: confirm, then regenerate.
7. Withdraw a player in a published round: the board stays and no auto result is recorded.
8. Reinstate A: A is eligible again.
9. Use a second browser to remove a clean player while the first saves manual pairings that include them: the save shows "no longer entered… refresh".
10. Change a registration with history to Withdrawn, then soft-delete one: the entry becomes inactive with the expected `withdrawn_round`, and the audit shows `enrollment_released`.
11. Confirm a non-staff user has no withdrawal actions.
12. Add a late entrant: behaviour is unchanged.
13. Check-in desk: multi-select, check one player in elsewhere, refresh: only that player leaves the batch.

## 8. Outstanding risks

1. The privileged paths in section 4 (TRUNCATE, disabled triggers, owner/superuser) and REPEATABLE READ snapshots are not covered.
2. Deadlocks under heavy concurrent bulk writes are possible. PostgreSQL aborts one side safely, and the request must be retried.
3. Updating legacy rows whose players are no longer entered will be refused on any player-column change. Unrelated column updates are not affected.
4. Each history write adds one indexed lookup and a row share lock. Hosted performance was not measured.
5. Re-approval does not reinstate (see section 3).
6. Hosted schema parity, CI Vercel run and hosted UI checks are unverified.

## 9. Approval required

1. Apply revision 3 to staging, then to production.
2. Accept the registration behaviour change: withdraw instead of delete for players with history, plus the audit events.
3. Decide whether re-approval should reinstate a withdrawn entry.
4. Accept the residual risks in section 8.
5. Run a real Vercel/CI build and the staging checklist before release.
