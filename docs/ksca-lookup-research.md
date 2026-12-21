# KSCA identifiers: official sources and manual fallback

Reviewed 24 October 2026. KSCA here means **Karnataka State Chess Association**, not the similarly abbreviated cricket association. The official chess domain is https://karnatakachess.com/.

## Source findings

| Official source | Findings and limits |
| --- | --- |
| https://karnatakachess.com/player-search-v2/ | Public page instructs users to search by name or KSCA ID and describes renewal via “renew now”. This establishes a manual search interface, not a licensed automated API. Successful current record responses were not verified. |
| https://karnatakachess.com/player-search/ | Older official search page; current active status was not established. |
| https://karnatakachess.com/player-registration/ | Indexed notice describes the registration system as temporarily unavailable while being updated. That notice may change; it is not evidence of dataset availability or freshness. |
| https://karnatakachess.com/payment/ | Links to registration/renewal of KSCA IDs. |
| https://karnatakachess.com/terms-and-condition/ | Reviewed material describes the association/objectives but does not establish express automated-use or redistribution permission. |

No documented public API, licensed current downloadable dataset, authorized automated access, coverage guarantee, refresh cadence, or request-limit policy was found in these reviewed sources. This is not proof that an unpublished integration cannot exist. Public browser access is not permission for automated reuse; unknown limits are not unlimited access. No protected pages were scraped, endpoints reverse-engineered, access controls bypassed, or player records imported.

## Implemented support

KSCA already uses the shared `SmartIdentifierField` in Add/Edit Player, grouped public Federation IDs and legacy `ksca_id` registration fields. This work makes the empty-field disclosure accurate: automatic verification is unavailable, rather than claiming no public search exists. Populated values remain explicitly manual/unverified. No fictional loading/not-found/verified-result states are added for a disabled lookup provider, and a manual value cannot fill an unverified player name.

The existing 3–30 letters/digits/slash/hyphen validator and organizer-required settings remain authoritative. Invalid input survives for rejection, step-owned registration answers survive remounting, and `ksca_id` stays separate from FIDE, AICF and External ID. No working FIDE/AICF lookup code, imports, payment logic or authorization boundaries were changed.

## Storage and migration

The existing pending `db/migrations/20261104000000_player_federation_ids.sql` adds nullable `players.ksca_id`; registration stores the ID in its answers, and the shared transactional resolver maps only configured fields to the correct player column. Exact matching is organization-scoped. Duplicate new writes, inconsistent matches and replacement/clearing of a nonempty identifier fail for organizer review. No backfill or new permissions are introduced.

No new migration or production write was made. Review and apply the existing federation-ID migration through the external database process before certifying persisted hosted workflows; see `docs/player-federation-ids-rollout.md`. The live hosted schema was not re-read in this task; migration source and isolated PostgreSQL execution are not a live deployment check.

## Enabling automatic verification

Obtain written KSCA approval and an approved API or licensed current dataset. Confirm permitted fields/purposes, retention and redistribution, credentials, quotas, refresh schedule, coverage, correction and revocation rules. Implement a server-only provider adapter returning the shared contract; enable ID/name capabilities only when actually supported. Test authorized matches, not-found, timeout/error/retry and explicit result selection before enabling verification. A local organization record match must never be labelled official verification.

## Checks

- **Tests actually run:** `bunx vitest run tests/player-lookup tests/registration/federation-ids.test.ts tests/registration/federation-ids-mapping.test.ts tests/registration/federation-ids-ui.test.tsx tests/players/rating-input.test.tsx` — **136 passed across 14 files**. This includes the entire existing FIDE/AICF lookup suite, KSCA manual/public/Add Player interactions, optional and required fields, builder round-trip, step remounts, isolated PostgreSQL mapping/readback, exact matches, duplicates, conflicts, preservation and organization isolation. No real FIDE import was started.
- **ESLint actually run:** `bunx eslint .` — **0 errors, 55 existing warnings**. A separate check of changed files also passed without diagnostics. The project is not warning-free.
- **Production build:** the environment's automatic production check reported **build OK** after the edits. A manual production build was not run because the environment performs it automatically.
- **TypeScript:** no standalone TypeScript command was run; this environment automatically handles compilation/typechecking, but the available log exposes only `build OK`. Separate TypeScript-clean certification remains unverified.
- **Deployment / real-user acceptance:** no production or Vercel deployment was performed or verified. Hosted schema and authenticated Add Player/public-registration approval/readback remain unverified without a reviewed migration and an available organizer session. Isolated tests are not a production end-to-end claim.