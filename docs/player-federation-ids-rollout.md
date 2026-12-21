# Federation IDs rollout

## Schema review (read-only)
On 24 October 2026, a read-only Data API column probe against the configured existing project `pyknidivuojekpzfsylk` confirmed `players.external_id` is readable but `players.fide_id`, `players.aicf_id` and `players.ksca_id` each return PostgreSQL `42703` (column does not exist). The pending migration is therefore not applied in its required schema state. No private rows were read, migration-history claim made, or hosted writes performed. Registration answers already accept separate JSON properties.

## Pending schema changes
`20261104000000_player_federation_ids.sql` adds three nullable text columns to players, one registration field enum value, a new-write guard, and replaces the existing shared registration-to-player resolver. Registrations keep IDs in their existing answers object (no duplicate typed columns). There is no backfill, deletion, unique index, RLS change, public player grant, or FIDE import.

New identifiers are trimmed, validated and checked per organization under a transaction lock. Existing nonempty identifiers cannot be cleared or replaced through ordinary writes; conflicting approval fails with an organizer-review message and rolls back. Existing legacy FIDE External IDs participate in exact matching without being copied or overwritten. Multiple exact identity matches require review, never a name-similarity merge.

## Required production steps
1. Back up production, review schema drift and existing duplicates, and test in staging with the same existing migrations. Review column-level grants if your deployment uses them.
2. Apply this migration using your existing external Supabase migration process. Do not launch another FIDE import. Do not publish forms containing the new type until the enum addition commits.
3. Deploy the code using existing GitHub/Vercel settings and environment variables.
4. As an organizer, save/reopen a draft and published form, submit the three IDs publicly, approve, and read the linked player. Test conflicts, event-child approvals, and cross-organization access with separate sessions.

The migration has not been applied to production. Live authenticated registration/player writes and deployed Vercel output have not been verified. Optional lookup misses never prevent syntactically valid manual IDs; AICF/KSCA remain unverified.

## Checks performed
- 112 focused tests pass across 15 files, including actual public/manual input interactions, builder round-trip, real migration execution in isolated PostgreSQL, exact matching, rollback on conflict, legacy records and RLS denial.
- Automatic production compilation reports `build OK`. A separate TypeScript diagnostic result is not available; do not treat the compilation status as a standalone TypeScript-clean certification.
- ESLint reports zero errors and 55 existing warnings (not warning-free).
- A wider registration/player run exposed eight unrelated failures in four registration test files: stale Form Details/mandatory-email assertions and missing `matchMedia` browser mocks. These were not changed as part of identifier work. Player rating tests were updated to supply the query provider now required by the always-visible FIDE lookup, and pass.
- GitHub/Vercel configuration was preserved; a real Vercel deployment and authenticated production end-to-end checks remain pending the unapplied migration.