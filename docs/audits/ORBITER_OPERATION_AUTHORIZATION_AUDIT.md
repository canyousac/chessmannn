# Orbiter Operation Authorization Audit (Sprint 4)

Scope: every tournament operation reachable from the Orbiter workspace
(Overview, Players, Check-in, Rounds, Standings, Playoff, Results), audited at
three layers — route/UI, server function, RLS policy.

## Phase A — findings before this sprint

| # | Finding | Layer | Severity |
|---|---------|-------|----------|
| 1 | No tournament server function called any permission check. `requireSupabaseAuth` only proves *a* session exists, so any signed-in Orbiter could invoke `recordResult`, `generateRound`, `bulkCheckIn`, `createPlayoff`, `unenrollPlayer`, … by calling the RPC directly. Route-level module gating (Sprint 3) is presentation only. | server fn | critical |
| 2 | `can_write_tournament()` allowed **any live orbiter assignment** to write **every** tournament table, ignoring which permissions the assignment holds. A `standings`-only Orbiter could write results and delete rounds. | RLS | critical |
| 3 | `tournament_players` writes (enroll / unenroll / seed) were governed by the same blanket rule, so Orbiters could alter the tournament's structure. | RLS | high |
| 4 | Opposite direction: `registrations`, `registration_payments`, `registration_checkins` and `players` were restricted to `is_org_member(...)`, which by design excludes Orbiters. A check-in Orbiter could not read the roster it was assigned to, nor write attendance. | RLS | high |
| 5 | Read paths (`getStandings`, `getCrossTable`, `getFinalResults`, `listEnrollments`, `listRounds`, `getPlayoff`, `getTournamentPlayerFields`) had no module check, so a granted Orbiter could read modules it was not granted. | server fn | medium |

## Phase B — permission map (now enforced)

Catalog: `src/services/academy/operation-authorization.ts` (`TOURNAMENT_OPERATIONS`).

| Operation | Server function | Permission | Mutates | Orbiter allowed |
|---|---|---|---|---|
| overview.read | `getTournamentBySlug` (RLS-scoped) | overview | no | yes |
| overview.update | `updateTournament` / settings | overview | yes | no (staff only) |
| players.read | `listEnrollments`, `getTournamentPlayerFields` | players | no | yes |
| players.enroll / unenroll / seed | `enrollPlayers`, `unenrollPlayer`, `updateEnrollmentSeed` | players | yes | no (staff only) |
| checkin.read | `listTournamentCheckins` | checkin | no | yes |
| checkin.validate | `validateCheckInScan`, `validateCheckInRegistration` | checkin | no | yes |
| checkin.mark / bulk / undo | `confirmCheckIn`, `bulkCheckIn`, `undoTournamentCheckIn` | checkin | yes | yes |
| rounds.read | `listRounds`, `getRound`, `getRoundEligibility` | rounds | no | yes |
| rounds.generate / savePairings / publish / unpublish / start / delete / complete / unlock | `generateRound`, `savePairings`, `publishRound`, `unpublishRound`, `startRound`, `deleteRound`, `completeRound`, `unlockResults` | rounds | yes | yes |
| standings.read | `getStandings`, `getCrossTable` | standings | no | yes |
| playoff.read | `getPlayoff` | playoff | no | yes |
| playoff.create / start / evaluate / recordResult / clearResult / reset / update / delete | `createPlayoff`, `startPlayoff`, `evaluatePlayoffRequirementFn`, `recordPlayoffResult`, `clearPlayoffResult`, `resetPlayoff`, `updatePlayoff`, `deletePlayoff` | playoff | yes | yes |
| results.read | `getFinalResults` | results | no | yes |
| results.record / clear | `recordResult`, `bulkRecordResults`, `clearResult` | results | yes | yes |

Rule: an Orbiter may mutate only inside operational modules
(`checkin`, `rounds`, `playoff`, `results`). Structural changes stay
academy-staff-only — the read-only Players module of the workspace is now an
API guarantee, not a UI choice.

## Phase C — enforcement

1. **Pure decision** — `decideOperationAccess()` layers the operation catalog on
   top of the existing `decideTournamentAccess()`; one rule set, unit tested
   (`tests/academy/operation-authorization.test.ts`).
2. **Server guard** — `src/services/academy/operation-guard.ts` resolves the
   tournament from whatever id the caller supplied (tournament, round, pairing,
   playoff, match, enrollment) *before* deciding, so a hand-crafted RPC cannot
   smuggle an id from another academy or another module. Denial throws
   `403`/`404` `Response`.
3. **Database** — `db/migrations/20260840000000_orbiter_operation_authorization.sql`
   adds `can_write_tournament_area(tournament, permission)`,
   `can_manage_tournament()` and `orbiter_has_write_permission()`; rewrites the
   write policies of `rounds`, `pairings`, `results`, `playoffs`,
   `playoff_players`, `playoff_rounds`, `playoff_matches` to require the exact
   module permission; makes `tournament_players` writes staff-only; and grants
   assigned Orbiters the reads/writes they legitimately need on `players`,
   `registrations`, `registration_payments` and `registration_checkins`.

Even with the migration unapplied, layers 1–2 already block every operation;
the migration removes the database as an independent bypass.
