# KSCA final verification — 24 October 2026

## Intended external database: migration not applied

The public-key, zero-row column probe confirmed the configured host matches the existing project `pyknidivuojekpzfsylk.supabase.co`. `players.external_id` returned HTTP 200; `fide_id`, `aicf_id` and `ksca_id` each returned HTTP 400 / PostgreSQL `42703`, column does not exist. This is actual hosted schema evidence, not a conclusion from local migration files. The migration-history table was not queried, and no private player rows or hosted writes were involved.

Review `db/migrations/20261104000000_player_federation_ids.sql` before applying anything. An unchanged downloadable SQL copy was supplied for review. It adds three nullable player text columns and the grouped registration-field enum value, creates a validating/organization-locked conflict trigger, and replaces the shared registration-to-player resolver while retaining invoker rights. Registration IDs stay in answers JSON. No backfill, new unique index, RLS policy/public player grant, deletion of production rows or FIDE import is included. Review existing grants, migration prerequisites and drift in staging before application.

## Actual verification versus automated tests

- **Hosted database:** only schema availability was checked. No production test player was created because the KSCA column is missing. Hosted Add Player and public approval readback remain blocked by migration review/application and an organizer session.
- **Isolated Add Player persistence:** the test renders the actual Add Player dialog, enters `KSCA-1234` and External ID `CFC-456`, submits through the actual `insertPlayerRow` helper into a file-backed PGlite database using a test-only Data API adapter, closes/reopens the database, reads the saved row and reopens the actual Edit Player dialog. KSCA and External ID survive; FIDE/AICF remain null. This proves real isolated SQL storage/readback and UI interaction, **not** the hosted Supabase/auth/network flow or a Playwright browser session.
- **Isolated registration mapping:** actual migration/resolver execution verifies exact KSCA linking, filling an empty KSCA column on an existing player, idempotence, blank-submission preservation and refusal of conflicting replacement. Existing FIDE/AICF/External IDs remain unchanged. Tests reject duplicate KSCA writes, inconsistent multi-ID matches and unauthorized direct authenticated writes/decisions under isolated RLS; anonymous resolver access is denied.
- **Validation/compatibility:** tests cover KSCA optional/organizer-required settings and saved builder configuration, invalid input retention, grouped and legacy field persistence, and forms with no KSCA descriptor/requirement. Undeclared KSCA answers never populate a player identifier.
- **Manual-only:** no automatic lookup was added; provider remains unavailable and manual values explicitly unverified. Existing working FIDE lookup and imports are unchanged.

## Commands and check results

- Relevant Vitest command includes all `tests/player-lookup` suites, `tests/players/ksca-persistence.test.tsx`, federation-ID UI/schema/mapping tests, registration hardening and player rating tests. Initial full run: **164 passed in 16 files**; final compatibility test results are reported in the closing update.
- `bunx eslint .`: **0 errors, 55 existing warnings**. Not warning-free.
- **Standalone TypeScript: NOT RUN.** Workspace instructions prohibit manually running project typechecks; the environment performs automatic checks. The hosted checks result contains no standalone configured checks, and build diagnostics contain no compiler diagnostics. Neither is a standalone TypeScript pass; TypeScript-clean certification is outstanding.
- **Production compilation:** automatic preview compilation reports `build OK`; the hosted build inspected (`br_782a4dd8-c009-4347-8f82-76da7eeeacbd`, prior feature commit) succeeded with no diagnostics. No manual production build or Vercel deployment was executed. Latest automatic status must be read after edits; successful local compilation is not production deployment verification.

## Remaining deployment steps

1. Review the supplied migration, prerequisites, grants and existing data; apply in staging through the existing external database process, then recheck columns/trigger/resolver and enum.
2. Run a standalone TypeScript check in CI or an environment permitting it; record its actual exit status and fix failures before readiness certification.
3. With an organizer session, verify hosted Add Player save/reopen and public registration submission/approval/readback, duplicate/conflict handling, existing forms, and cross-organization authorization. Do not fabricate a session or bypass auth.
4. After review, apply the migration to the intended production project and deploy via existing GitHub/Vercel settings. Configure canonical environment names and production APP_BASE_URL without exposing credentials, then repeat deployment smoke checks.

Production readiness is **not certified**. No migration was applied, automatic KSCA lookup added, or FIDE import started.