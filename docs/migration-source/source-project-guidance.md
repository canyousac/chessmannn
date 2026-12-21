<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

<!-- LOVABLE:END -->

- Deployment asset recovery has one listener owner in router.tsx and one sessionStorage guard per hashed entry; never re-arm it by elapsed time, bypass dirty-input/offline checks, or swallow unrecoverable preload errors, because competing handlers can loop or discard edits. Diagnostics only emit allowlisted event/reason/build fields; query retry rules apply to reads, not mutations.

- Public standings/scores use published spectator pairings only; the shared scheduled-round report keeps screen, print and exports consistent.
- RoundsPanel keeps mutations and parallel round/timer refreshes; scheduling immediately displays the returned saved deadline. RoundOverview owns presentation; RoundCountdown only displays/collapses deadlines and calls existing edits/cancellation, with measured browser-only morphs and a separately scoped RoundTimerIcon; why: avoid serial refresh delays, SVG ID collisions or forked lifecycle/timer state.
- RoundGenerateDialog presents the server eligibility preview through ResponsiveDialog and delegates confirmation to RoundsPanel; the no-registration fallback uses active enrollments and the two-player guard mirrors the existing server minimum, so presentation cannot replace pairing authorization or pool resolution.
- Check-in lives only inside Players; legacy check-in URLs resolve there while its server authorization stays independent.
- Manually enrolled players get an approved `source='organizer'` registration via a deferred trigger; registration lists exclude these entries.
- Workspace navigation uses Phosphor duotone icons; utility controls keep Lucide.
- NotificationBell owns inbox data and deep-link resolution; NotificationsMenu is presentation-only with local display filters, so sidebar styling cannot change delivery or recipient authorization.
- Standings search lives in shared ResultsStandingsTable and filters display rows only, preserving the full report model for print/exports.
- Attendance defaults to present (isPresent in src/lib/checkin/attendance.ts); only explicit checked_in=false excludes a player from pairing.
- Public tournament snapshots carry optional parent-event context so event-linked results return to the section chooser without touching standalone results.
- Help & Support uses shared tabs; Report a bug keeps the existing dialog and submission flow.
- Event chooser styles stay under `.event-public`; summary, progress and field bars use the public event snapshot, without changing spectator access.
- The public tournament page extends the event shell under `.tournament-public`, keeping the shared standings report and spectator snapshot; its styling must not fork results logic.
- Registration shares `.registration-reference` and PublicResultsHeader; keep adapters, validation, selection, payments and branding. Form descriptions stay payload-only; public descriptions use event data.
- CompletePaymentScreen shares public event appearance controls and the document-level theme across both token pages.
- Share-preview images use /api/public/share-image.jpg, a compact JPEG re-encode (WhatsApp drops large images); pages keep the original upload.
- Tournaments nav is active for `/tournaments` and `/events` details; both share a workspace.
- Event sharing uses one Share control with a segmented public-page/registration-form switch; compact headers never expose the raw URL.
- EventDetailsPanel owns event edits and the archive/restore/delete card closing the section (screen keeps mutations); legacy settings redirects there, keeping slugs, reads and authorization.
- Event and tournament management headers reuse one responsive Dates/Venue/Field strip, resolving event inheritance first.
- Join-community buttons lead with the shared WhatsappLogo component.
- Event, tournament and registrations use CenterTabBar pill tabs; Registration Center alone keeps underline tabs. CenterSection/TableFrame radii match events.
- Creation dialogs share scoped tournament styles but keep separate validation and payloads; mobile sheets skip desktop zoom, blur and autofocus; creation skips the unused event-picker query.
- TournamentDetailsPanel owns tournament edits in the organizer-only details tab; legacy settings URLs redirect there, preserving shared fields, validation and update authorization.
- Payments keeps aggregate/paged reads and inbox decisions; display names use scoped reads, never changing accounting. Card grids keep actions visible.
- Round auto-completion stores only rounds.auto_complete_at (DB triggers arm/clear it); the conditional transition in completion.server.ts completes a round once.
- Scheduled starts persist rounds.auto_start_at relative to published_at; manual and automatic starts share the conditional transition in start.server.ts, with DB-trigger cancellation and the authenticated reconciliation/secret-protected scheduler; why: timers must survive browser closure and cannot double-start or revive unpublished rounds.
- Onboarding tour and `/demo`: `src/components/onboarding/AGENTS.md`.
- Registration workspace, status, attendee and landing rules: `src/components/registration/AGENTS.md`.
- Public UI: `src/components/public/AGENTS.md`. ResponsiveDialog headerClassName is desktop-only to preserve sheets.
- Event component rules: `src/components/events/AGENTS.md`.
- Card appearance choices and automatic-art visit counters stay device-local and independent per tournament; why: theme collisions must not displace unrelated cards or write shared tournament records.
- Tournament rules: `src/components/tournaments/AGENTS.md`.
- Event Orbiter pills use live workspace event-grant IDs plus assignment metadata, not global role.
- Tournament list uses CenterTabBar for desktop archive/type selection and FilterPopoverButton on mobile; query/permission logic stays untouched so presentation cannot alter access.
- Payment rules: `src/components/payment/AGENTS.md`; fee editor: `src/components/payment/settings/AGENTS.md`.
- Workspace nav role resolves in the _authenticated beforeLoad (memoized per user, mirroring bootstrap's earliest membership) so the first sidebar render matches the final menu.
- Contextual tips rules: `src/components/tips/AGENTS.md`.
- Ads rules: `src/components/ads/AGENTS.md` (shared delivery slots, eligibility/dismissal, no workspace ads except admin preview).
- Featured relationships stay separate from event sections (staff-authorized writes, public-safe reads). Menu banner cards use anonymous published-form links, not ad delivery.
- Feedback rules: `src/components/feedback/AGENTS.md`. Save popups share FloatingSaveBar; display-contents keeps sticky bounds; owners keep validation; panel-enter ends backwards so held transforms can't trap fixed bars.
- External Supabase only; SB_* map via src/lib/env-alias.ts; Vercel uses canonical names.
- Arbiter details Save uses the client-safe orchestration in orbiter-details.ts to chain existing independently authorized server calls in one pending mutation; why: automatic account linking must preserve server guards and keep duplicate Save attempts disabled.
- Password recovery uses the existing browser client and early SDK recovery evidence correlated with verified claims/getUser; public recovery pages never accept an ordinary session or URL flags alone. SMTP remains externally configured and transactional sending is unchanged.
- External password-reset email HTML lives in docs/email for manual hosted-template installation; retain Auth's ConfirmationURL placeholders and use exact login-page ChessManagerLogo PNG exports from public/email at absolute production-domain URLs (not preview hosting) so external Vercel deployments serve email images independently of Lovable. Preserve light/dark switching and the light-background fallback.
- Player Excel shares scoped reads and collected-detail projection; public/organization CSV stays separate for privacy/import compatibility.

- PayU settlement resolves every gateway transaction (mihpayid) under a reference via resolvePayuReference; verify_payment only returns the latest, so other mihpayids are checked with check_payment.

- Email is mandatory on every public registration form via the runtime rule withMandatoryEmail (src/lib/registration/mandatoryEmail.ts) applied wherever public/self-edit fields are normalized; PayU checkout never invents a payer email and refuses with missing_email; why: existing saved forms gain Email without organizer edits and PayU only receives real participant emails.
- Player ID lookup (FIDE/AICF/KSCA) uses server provider adapters behind one PlayerLookupResult contract and SmartIdentifierField in player, grouped and legacy registration fields; FIDE reads the imported official rating list, AICF/KSCA stay manual until an authorized source exists (docs/player-id-lookup.md); why: a public search page is not permission for automated reuse, and manual values must remain unverified and reach shared validation without being discarded.
- FIDE list import rules: `src/lib/player-lookup/AGENTS.md`.
- Supabase API calls run under pg-safeupdate: every DELETE/UPDATE inside RPC functions needs a WHERE clause; why: unfiltered statements fail with 21000 at runtime (broke fide_start_import).
- Federation ID groups use a strict object answer and shared provider validators; player identifiers promote only through the existing transactional resolver, with organization-locked conflict guards and no External ID repurposing, to preserve identity and authorization boundaries.
- Arbiter edits use academy-local notification contacts and never change Auth user IDs; the Auth sign-in email moves to a corrected contact only for accounts proven never-used and pending setup (orbiter-setup-status.ts), never for established or unknown accounts; trusted RPCs reject account/invite conflicts and audit corrections while leaving access rows intact. Invitation sends reserve durable attempts, derive live assignments and recipient server-side, and never email passwords; why: correcting contact information must not transfer verified account ownership or duplicate access.
- Reviewed migrations with data reshaping ship a paired rollback under db/rollbacks/ that aborts unchanged when legacy cannot represent the data, both exercised on disposable PGlite in tests; why: rollback must be proven, not assumed safe because SQL runs.
- Player withdrawal uses tournament_players.is_active/withdrawn_round via planWithdrawal (src/lib/tournaments/withdrawal.ts); Remove from tournament is refused once a player has pairings (docs/player-withdrawal.md); why: deleting enrollments loses standings history and opponents' results.
- Check-in selection reconciliation uses check-in eligibility against the full attendance roster, independently of general club/export selection; why: refreshed checked-in rows must leave the check-in batch without discarding eligible hidden selections or reverse-action support.
- Proposed enrollment history guard: triggers refuse deleting/re-pointing entries with history (cascade exception); history writers lock entries FOR SHARE then require enrollment (and round eligibility for pairings/byes); registration exits withdraw historical entries; race check in db/tests; why: RLS can't protect service-role writes and app checks race.
- Archive is the archived_at flag, independent of status/visibility; legacy events (status='archived') restore only with an organizer-chosen status via LegacyEventRestoreDialog (docs/legacy-archived-events.md); why: their previous status was never stored, so inferring it could publish or hide events wrongly.

- Artwork Themes on/off page swap: `src/components/classic/AGENTS.md`.