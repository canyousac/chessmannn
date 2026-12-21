# AICF lookup: source review and safe fallback

Reviewed 24 October 2026. This review establishes neither legal advice nor that an unpublished API cannot exist.

## Official sources found

| Source | Evidence and limits |
| --- | --- |
| https://aicf.in/player-search/ | Official public Player Search page. Public accessibility does not establish permission for third-party automated requests or redistribution. |
| https://prs.aicf.in/players/ | Official PRS JavaScript player listing. Indexed columns include AICF ID, first/last name, city, state, gender and status; indexed content showed “No Data”. Current successful ID/name results and coverage were not verified. No undocumented endpoints were reverse-engineered. |
| https://prs.aicf.in/certificates/download | Official certificate page accepts AICF ID or FIDE ID. This is not a documented lookup API or data-reuse licence. |
| https://aicf.in/wp-content/uploads/2023/04/aicf-registerd-player.pdf | Public historical registered-player list contains names and AICF/FIDE IDs, with shown expiry dates of 31 March 2023. It is too old for current verification and has no established reuse licence. Not imported. |
| https://aicf.in/terms-and-conditions/ | Reviewed registration/service terms do not establish a licence for bulk extraction, republication or automated lookup. |

No documented public API, current licensed dataset, third-party reuse authorization, published update frequency, coverage guarantee or rate-limit policy was found in the reviewed sources. Unknown is not unlimited: ChessManager makes **no AICF lookup requests**. No protected pages, authentication bypass or invented verification results are used.

## Implemented fallback

- Add/Edit Player, grouped Federation IDs and legacy standalone registration fields use `SmartIdentifierField` for AICF with the existing shared identifier schema.
- Empty and populated AICF controls disclose that automatic verification is unavailable/manual. Entry never creates an officially verified or local-match result, and never fills a name from an unverified ID.
- Required/optional configuration, form-step answer ownership and separate `aicf_id` storage are preserved. Manual IDs accept the existing 3–30 letters/digits/slash/hyphen syntax; invalid text is preserved so validation rejects it rather than silently saving a blank answer.
- FIDE lookup, its imports and provider behavior are unchanged. KSCA uses the same manual fallback and existing provider-adapter boundary; lookup remains disabled until an authorized source is supplied.
- Existing confirmation-by-selection behavior applies only to FIDE's verified results. No fictitious AICF loading, not-found or retry states are shown when there is no request to make.
- The existing transactional registration resolver and organization-scoped ID conflict guard are untouched. No private player search or public player permissions are added.

## What enables automatic lookup later

Obtain written AICF authorization and either a documented API or a licensed, current dataset. Establish allowed fields, retention/redistribution, credentials, quota/rate limits, coverage, refresh schedule, revocation and data-correction rules. Then add a server-only `ProviderAdapter` using the shared result contract, timeouts and failure handling, enable the provider capability, and test real authorized ID/name responses and explicit participant selection. Never relabel an organization-local match as official verification.

## Migration and verification

No new migration, production data write, FIDE import, credential or RLS change is required for this fallback. Persistence still depends on review/application of the previously supplied `db/migrations/20261104000000_player_federation_ids.sql`; see `docs/player-federation-ids-rollout.md`. That migration has not been applied by this task.

- **122 tests passed across 13 files**, including every existing `tests/player-lookup` suite, grouped/legacy registration controls, Add Player, manual clearing/invalid entry, no requests to unavailable providers, FIDE matches/not-found/network failure, and isolated PostgreSQL exact AICF matching, duplicates and conflicting acceptance rollback.
- **Automatic production check: build OK**, observed after the application edits. No production build was launched manually because this environment runs it automatically.
- **ESLint: zero errors, 55 pre-existing warnings**; not warning-free.
- **Standalone TypeScript check: not certified**; this environment's automatic production check is not evidence of a separate clean TypeScript diagnostic run.
- **Live browser:** `/` renders with the ChessManager title and no page errors. There is no available organizer session or public registration link on that screen; authenticated production acceptance/readback remains unverified. UI interactions and resolver readback were exercised in the automated tests, not represented as a real hosted end-to-end approval.
- **GitHub/Vercel:** existing configuration preserved; no deployment performed or certified.

Public manual entry must not be mistaken for official verification. Production acceptance/readback needs the reviewed external migration and an organizer session.