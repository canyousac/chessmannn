# Project roadmap

## Supplied tournaments list design
- [ ] Apply supplied event-list headers, artwork, menus and nested-row presentation on desktop and phone without changing data access, stars or reordering
- [ ] Verify appearance controls, navigation, folding and existing regressions; external authenticated records and Vercel certification require staging access and CI evidence

## Supplied tournament section and card details
- [x] Apply uploaded card/detail presentation while retaining real tabs, permissions, sharing and attach/detach actions
- [x] Carry device-local card appearance into the tournament header and preserve separate theme/artwork controls
- [x] Verify 25 regressions, targeted lint clean, project lint 0 errors/55 existing warnings, automatic build OK and desktop/phone/tablet demo presentation without overflow or runtime errors; external authenticated records remain unavailable

## Separate artwork and theme colours
- [x] Correct theme changes with pinned artwork: clear design and colour overrides and select a related design; 41 regressions pass, actual isolated card controls verified, targeted lint clean and automatic build OK (external authenticated records remain unverified)
- [x] Add independent artwork colour controls without changing card theme or artwork design
- [x] Theme changes restore theme-related artwork colouring; design picks no longer change theme
- [x] 40 regressions pass; actual colour controls verified with isolated cards; project lint 0 errors/55 existing warnings and automatic build OK; authenticated external records and separate Vercel certification remain unavailable

## Independent card themes and artwork shuffle
- [x] Allow chosen theme collisions without changing any other card's colour or artwork
- [x] Rotate automatic artwork on theme changes, including returning to a previous theme; explicit artwork stays fixed until the next theme change
- [x] 38 regressions pass; real controls verified with isolated cards, project lint 0 errors/55 existing warnings, automatic build OK; authenticated external records and separate Vercel certification remain unavailable

## Physical corner-art organization
- [x] Move fifty originals into existing nature folders plus three necessary abstract/brush/organic folders; two collisions use existing subfolders without renaming
- [x] Preserve legacy saved keys and URL selections through shared helpers; registry paths and picker use physical folders; old direct root HTTP URLs are no longer served
- [x] Verify 170 unchanged SVGs, no root SVGs, 120 nature paths untouched, all new URLs, desktop/phone saved selection/reload/reset, 26 tests, lint 0 errors/55 existing warnings, automatic build OK
- [ ] Standalone Vercel production certification and authenticated external records — require CI evidence and external staging access

## Existing artwork categories
- [x] Assign all 50 root SVGs to ten visual categories, using rendered artwork inspection, without changing files or public URLs
- [x] Add All Designs / Existing Designs / Nature Designs filters and individual category labels
- [x] All 170 SVG fingerprints unchanged; 50 original URLs pass; desktop/phone filters/search/selection/reload/reset pass; 25 regressions pass; lint 0 errors/55 existing warnings; automatic build OK
- [ ] Standalone production/Vercel certification and authenticated external records — require CI evidence and external staging access

## Nature corner-art collection
- [x] Preserve all 50 original SVGs byte-for-byte and add all 120 categorized source SVGs
- [x] Centralize recursive registry generation, measured colours, nested paths and legacy rendering
- [x] Add categorized/searchable artwork selection in the card menu, device-local like existing colour choices; no database changes
- [x] Verify all 170 URLs, 24 regressions, desktop/phone selection/reload/reset, project lint (0 errors/55 existing warnings) and automatic build OK
- [ ] Authenticated external event records and standalone Vercel production certification — require external staging access and CI evidence; no manual builds/typechecks permitted here

## Production deployment reliability audit
- [x] Audit startup, duplicate recovery listeners, SSR boundaries and available cache/Vercel evidence; exact incident remains unproven
- [x] Consolidate bounded asset recovery with conservative native-input protection and allowlisted diagnostics; retain genuine failures
- [x] 108 focused tests passed; project lint 0 errors/55 warnings, changed-file lint clean, automatic build OK; localhost missing-asset recovery and dirty/offline preservation checked; report in docs/deployment-reliability-audit.md
- [ ] Exact production root cause and two-deployment transition test — needs Vercel failure logs and staging deployments
- [ ] Standalone Vercel build/TypeScript certification — requires CI evidence; manual project builds/typechecks are prohibited here
- [ ] Authenticated external startup, slow-mobile staging, actual asset retention and legacy diagnostics privacy certification — needs external staging access/platform settings and further review

## Desktop archive access
- [x] Move Archived beside Standalone, retain Active default, remove desktop filter icon, preserve mobile filters
- [x] 53 archive regressions passed, changed-file lint clean, automatic build OK; desktop All → Archived → Standalone verified in demo (external authenticated records not verified)

## Updated Generate round confirmation
- [x] Match supplied eligible-player summary, segmented bar, attendance rows and mobile sheet
- [x] Preserve existing pairing operations; 28 focused tests passed, changed-file lint clean, project lint 0 errors/55 existing warnings and automatic build OK; isolated desktop/phone confirmation callbacks passed
- [ ] Authenticated generation verification — external signed-in access unavailable
- [ ] Standalone TypeScript/production Vercel certification — separate diagnostics unavailable; manual builds/typechecks prohibited here

## Updated clock pulse and animation
- [x] Match the supplied clock SVG, pulse and expand/collapse animation while preserving saved deadlines and controls
- [x] Verify 14 countdown/panel regressions, targeted lint clean, automatic build OK and isolated desktop/phone collapse/expand, controls and reduced-motion behavior; authenticated external round writes and separate TypeScript/Vercel certification remain unverified

## Special result menu
- [x] Remove duplicated primary result choices from More options
- [x] Prevent mobile scrolling from opening More options; preserve taps and keyboard access
- [x] Verify 43 focused regressions, targeted lint (0 errors, 2 existing warnings), automatic build OK and real mobile swipe/tap in sample rounds; no external authenticated result writes tested

## Smooth round timer updates
- [x] Refresh saved timers alongside round updates rather than waiting for a second refresh
- [x] Display the saved scheduled-start deadline immediately; 34 focused regressions pass, targeted lint has no errors, automatic build OK
- [ ] Verify authenticated live publishing/results — external authenticated access is unavailable; delayed reads verified with isolated UI tests

## Updated mobile round boards reference
- [x] Apply uploaded round tabs, heading/actions, summary and collapsible timer presentation without replacing authorized lifecycle or scheduling behavior; demo-only pause/reset and result-clear behavior not imported
- [x] Verify 61 round/result/shortcut/timer regressions, lint (0 errors, 55 existing warnings), automatic build OK and phone/tablet/desktop demo presentation without overflow or runtime errors; authenticated external writes and separate TypeScript/Vercel certification remain unavailable

## Supplied Rounds panel
- [x] Apply compact progress/header, pill round tabs and primary/secondary/overflow actions while retaining pairings and saved timers; scheduled-start pill renders only while remaining time is positive
- [x] Move small-screen round actions to the right of the round heading (primary stacked above the kebab, right-aligned) and keep the full "Generate round N" header label on phones; verify in demo at phone width plus regression tests and lint
- [x] Verify 19 lifecycle/scheduling regressions, targeted lint clean and automatic build OK; desktop/phone demo layouts and completed-round menu checked without horizontal overflow; external authenticated writes remain unverified

## Players sort options
- [x] Add shared sort menu for name, registration number, rating, attendance status and seed with reversible direction; change display order only
- [x] Run 23 sorting/player-action regressions, targeted lint clean and automatic build OK; verify sort menu and descending name order in the live demo

## Individual attendance button locking
- [x] Scope pending attendance to the player being updated, preserving bulk locks and existing authorized calls
- [x] Verify concurrent Ready/Not here updates, duplicate-click protection and failure recovery; 18 focused tests pass, targeted lint clean, automatic build OK (external authenticated persistence remains unverified)

## Supplied player action menu
- [x] Apply compact Edit / Withdraw or Reinstate / history-safe Remove menu and attendance status controls
- [x] Preserve authorized mutations, withdrawal acknowledgement and bulk eligibility; unsupported arbitrary round selection and automatic re-pairing remain excluded
- [x] Run 43 focused regressions, project lint (0 errors / 55 existing warnings), automatic build OK, and desktop/phone demo presentation checks
- [ ] Authenticated action persistence and standalone TypeScript/Vercel production certification — requires external authenticated staging access and CI evidence; demo inspection is presentation-only

## Withdrawal database protection and check-in selection review
- [x] Inspect repository deletion paths, schema, grants and policies without changing production; hosted schema read unavailable
- [x] Prepare minimal unapplied protection migration, rollback and isolated deletion tests
- [x] Reproduce and fix confirmed check-in selection reconciliation with regression tests
- [x] Run relevant tests and lint, inspect automatic build evidence, and report manual acceptance steps
- [ ] Comprehensive database integrity approval — identity-update guard and concurrent history-writer protocol need review and multi-connection staging tests
- [ ] Hosted schema/authenticated UI and standalone TypeScript/Vercel certification — requires staging access and CI evidence
- [ ] Production changes — awaiting explicit approval; do not migrate, modify records or deploy

## Scheduled round start
- [x] Add post-publish popup with 5, 10, or custom-minute scheduling and preserve manual start
- [x] Persist deadlines and add guarded automatic starting with scheduler support
- [x] Test scheduling, early manual start, cancellation and overdue reconciliation
- [x] Check lint and automatic diagnostics; document external database rollout and live verification limits
- [ ] Activate and verify in the external environment — requires reviewed database migration, minute-level scheduler configuration, and authenticated access

## Prevent duplicate Arbiter records on edit
- [ ] Trace record identity and edit/link transaction behavior
- [ ] Resolve safe account association with original record ID preservation
- [ ] Add isolated regressions for no record growth, identities, grants and failures
- [ ] Check tests, lint and automatic diagnostics; do not migrate, email or deploy
- [ ] Separate persistent Arbiter identity from Auth with reviewed backfill/rollback
- [ ] Review creation/invites, removal/permanent deletion and authorization under the separated model
- [ ] Prepare rollout documentation and isolated migration/association/removal regressions

## Simplify existing-account Save
- [x] Remove the extra confirmation and keep Save pending through account linking
- [x] Test automatic linking, protected failure paths and delivery failure with isolated calls
- [x] Check academy tests, lint and automatic build diagnostics
- [ ] Standalone TypeScript and production/Vercel certification — harness reports build OK but separate diagnostics are unavailable; manual builds/typechecks prohibited here
- [ ] Authenticated live verification — blocked by external account access; no real emails, migrations or deployment authorized

## Arbiter secure setup email workflow
- [ ] Review trustworthy Auth setup evidence and pending-account ownership
- [ ] Add pending-only corrected-address setup links and separate safe resend
- [ ] Test completion, corrections, expired links, failures and duplicate attempts
- [ ] Document detection and review migration/deployment changes without applying them
- [ ] Authenticated staging and inbox verification — requires staging access and approval

## Arbiter access editing and invitations
- [x] Review access authorization, account association and existing email delivery
- [x] Add conflict-safe contact editing and invitation resend with delivery feedback
- [x] Add isolated regressions for identity, assignments, failures and resend
- [x] Verify academy tests, lint and automatic build status; document migration and rollout approval
- [ ] Apply migration and verify authenticated editing/inbox delivery on staging — requires staging access and approval
- [ ] Standalone TypeScript and Vercel target certification — separate diagnostics/CI unavailable in this run

## Final KSCA verification
- [ ] Inspect intended external schema read-only and provide pending migration for review
- [ ] Retrieve standalone TypeScript diagnostics and production build status
- [ ] Verify isolated Add Player save/reopen, mapping, validation, conflicts and unauthorized paths
- [ ] Run relevant tests and lint; report live-versus-isolated verification and deployment blockers

## KSCA support
- [x] Research official chess registration/search sources and automated reuse authorization
- [x] Confirm shared unverified KSCA entry and add KSCA-specific persistence/requirement/conflict regressions
- [x] Run 136 tests and lint (0 errors/55 existing warnings), inspect automatic build OK, document deployment and source limits
- [ ] Automatic KSCA verification — requires approved API/current licensed dataset and written reuse permission, coverage and operational limits from KSCA

## AICF lookup
- [x] Research official sources and reuse constraints
- [x] Implement shared explicitly unverified AICF/KSCA manual fallback; preserve FIDE behavior
- [x] Verify 122 identifier tests, lint (0 errors/55 existing warnings), automatic build OK; document source and rollout limits
- [ ] Automatic AICF verification — requires authorized current API/dataset, reuse permission, coverage and operational limits from AICF

## Federation identifier fields
- [x] Add grouped builder/public field with shared identifier validation
- [x] Extend manual player creation and preserve External ID
- [x] Add minimal unapplied migration and conflict-safe approval mapping
- [x] Test validation, persistence, mapping and authorization; check lint and preview build
- [x] Document production migration steps and verification limits
- [ ] Production rollout and authenticated end-to-end verification — requires reviewed external database migration and staging/production session
- [ ] Standalone TypeScript/Vercel certification — separate diagnostics/deployment not available in this run

- [x] Read-only inspection of run, staging, live list, DB size
- [x] Identify timed-out statement (activation INSERT...SELECT with GIN trgm maintenance)
- [x] Confirm cleanup state (staging empty via fide_fail_import; live list empty, unchanged)
- [x] Write fix migration (superseded by existing shadow-swap migration)
- [x] Add PGlite regression test for activation timeout rollback (existing test retained)
- [ ] Production import retry — requires deploying/reviewing the existing fix; intentionally excluded from federation-ID work

## Duplicate start-time control removed
- [x] Hide the header "Change start time" pill while the countdown card is on screen, since its pencil already reschedules; "Schedule start" and the expired-timer escape hatch unchanged
- [x] Run 11 rounds panel/countdown regressions, targeted lint clean, typecheck clean, automatic build OK

## Round ready popup removal
- [x] Remove the "Round N is ready" popup; auto-completion keeps running from the countdown card with its cancel control, and the deadline is reached server-side as before
- [x] Run the round countdown and panel-action regression tests, lint and typecheck

## Mobile save bar pinned like desktop
- [x] Release the finished panel-enter transform (fill-mode backwards) so the fixed mobile save bar pins to the screen instead of the panel bottom
- [x] Keep the "Save changes" label visible on phones in the shared FloatingSaveBar instead of collapsing to an icon
- [x] Mobile and desktop Playwright checks, save-bar regression tests, lint/typecheck and build

## Archive flag completion
- [x] Unique migration version 20261112000100 (+ rollback), PGlite migration/rollback tests
- [x] Legacy event restore requires explicit organizer status choice; no inference or auto-publish
- [x] Update 3 outdated archive tests; add mixed-status, standalone, search, legacy and public-access coverage
- [ ] Apply migration to production — awaiting owner (manual, see docs/legacy-archived-events.md)
- [ ] Signed-in browser check of archive/restore — needs a test account on the external project
- [ ] 30 pre-existing unrelated test failures (branding/events/registration source checks, load timeouts)

## Event and tournament row menu, breadcrumb and hero status pill
- [x] Remove the row "more options" menu from tournaments nested inside an event card on /tournaments; standalone cards keep theirs
- [x] Remove the breadcrumb row completely on event and tournament detail screens, desktop and phone
- [x] Move the Public/Private visibility pill inside the hero card, directly after the Published status pill, on every screen
- [x] 3 new hero-pill regressions pass, changed-file lint clean (0 errors), automatic build OK; live preview inspection needs a signed-in session on the external backend, so the demo screen stayed on its splash
