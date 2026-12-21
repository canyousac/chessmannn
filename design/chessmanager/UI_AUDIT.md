# ChessManager — UI Audit (baseline)

High-level audit of the **current** application. No fixes applied. Findings are based on reading the route and component structure (`src/routes/_authenticated/*`, `src/routes/*`, `src/components/*`) and the token layer (`src/styles.css`).

Priority: **P0** critical usability · **P1** major UX/design · **P2** moderate · **P3** polish.

---

## Cross-cutting findings

| # | Finding | Priority |
| --- | --- | --- |
| X1 | No motion tokens exist (`--ease-*`, `--duration-*`); motion, where present, comes from `tw-animate-css` defaults — inconsistent curves and durations, no `prefers-reduced-motion` strategy. | P1 |
| X2 | No documented density/typography scale; heading sizes and text colours are chosen per screen, so hierarchy differs between modules (tournaments vs registration vs notifications). | P1 |
| X3 | Status semantics are implemented per feature (`RoundPhaseBadge`, payment badges, check-in tabs) rather than from one shared state-token map — a "paid"/"approved"/"checked-in" badge does not look identical everywhere. | P1 |
| X4 | Two visual languages coexist: the internal workspace (neutral shadcn) and the public event surface (`--hero`, `--gold`, `--register`, Plus Jakarta Sans). The boundary is undocumented and leaks in places. | P2 |
| X5 | Large route files (e.g. `admin.staff.tsx` 907 lines, `register.event.$slug.tsx` 554, `events.$id.tsx` 452) mix layout, state and presentation, making consistent restyling expensive. | P2 |
| X6 | Focus-visible styling relies on shadcn defaults; not verified against dark surfaces, coloured buttons, or table rows. | P1 |
| X7 | Touch-target sizing is not enforced; icon-only row actions in dense tables are likely below 44px. | P1 |
| X8 | Empty / loading / error states are implemented ad hoc per module (only check-in has a dedicated `CheckInEmptyState`). | P2 |

---

## Screen-by-screen

### 1. Organizer Dashboard — `_authenticated/dashboard.tsx`
- **Purpose:** entry point; org-level overview and analytics.
- **Strengths:** simple, fast; period selection exists (`PeriodSelect`).
- **Visual:** thin component set (`PlayerParticipationCard` only) — reads as a placeholder rather than a command centre.
- **UX:** does not surface the *actionable* queue (pending registrations, unverified payments, rounds awaiting results).
- **Hierarchy:** no clear "what needs me now" zone.
- **Responsive:** untested card stacking at 360px.
- **A11y:** analytics conveyed by chart colour without a text equivalent.
- **Opportunity:** restructure into "Now" (live tournaments + pending actions) above "Trends".
- **Priority:** **P1**

### 2. Tournament Dashboard — `_authenticated/tournaments.$slug.tsx` + `TournamentHeader`
- **Purpose:** hub for one tournament (rounds, players, standings, settings).
- **Strengths:** consistent header; phase select communicates lifecycle.
- **Visual:** tab strip and header compete; round/phase status is not immediately scannable.
- **UX:** the next required action (pair round, publish, enter results) is not promoted.
- **Responsive:** tab overflow behaviour on phones unverified; header metadata likely wraps.
- **Opportunity:** sticky compact context bar with tournament name, round, phase, and one primary action.
- **Priority:** **P0** (this is the most-used organizer screen during an event)

### 3. Create / Edit Tournament — `TournamentForm`, `TournamentFormFields`, `tournaments_.$slug.settings.tsx`
- **Purpose:** configure a tournament.
- **Strengths:** fields are already decomposed.
- **UX:** long single form without sectioning, progress, or a sticky save; timezone handling for start times is not visually explicit.
- **A11y:** required/optional marking and error summary conventions inconsistent.
- **Opportunity:** sectioned form + sticky save bar + unsaved-changes guard.
- **Priority:** **P1**

### 4. Participants / Tournament Players — `TournamentPlayersPanel`, `PlayersTable`, `players.tsx`
- **Purpose:** manage the player pool and enrolment.
- **Strengths:** dedicated enrolment menus, duplicate review banner.
- **Visual:** dense table with mixed-width columns; names truncate unpredictably.
- **UX:** bulk operations and enrolment sources are discoverable only through menus.
- **Responsive:** table almost certainly requires horizontal scroll on mobile with no stacked fallback.
- **A11y:** sort state and selection count announcements not guaranteed.
- **Priority:** **P0** (mobile table fallback) / P1 (rest)

### 5. Registration Center & Inbox — `registration-center.tsx`, `components/registration/inbox`, `builder`
- **Purpose:** review, approve, and configure registrations.
- **Strengths:** workflow panel and builder are well separated; preview exists.
- **UX:** approval is a high-frequency action but lives behind row navigation/dialogs; no keyboard-first triage.
- **Hierarchy:** pending count vs total is not the dominant element.
- **Responsive:** builder is desktop-only in practice.
- **Opportunity:** triage layout (list + detail drawer), keyboard shortcuts, batch approve with undo.
- **Priority:** **P1**

### 6. Check-in — `components/checkin/*`
- **Purpose:** on-site attendance, QR scanning, bulk check-in.
- **Strengths:** the most complete module — filters, tabs, bulk bar, scanner, empty state, pagination.
- **Visual:** many dialogs (`Bulk`, `Manual`, `Scanner`, `Details`) create a modal-heavy flow on the exact surface used one-handed.
- **UX:** scanning + manual search should be one screen, not separate dialogs; success feedback must be instant and unmissable.
- **Responsive:** pagination in a live check-in flow is a mobile anti-pattern.
- **A11y:** scan result must be announced, not only shown.
- **Priority:** **P0**

### 7. Pairings — `PairingsTable`, `PairingEditorDialog`
- **Purpose:** display and adjust pairings.
- **Strengths:** editing is isolated in a dialog; table is straightforward.
- **Visual:** board numbers and ratings likely not tabular-aligned; colour (white/black) distinction relies on text.
- **UX:** no keyboard-first result entry path; no print/projector view called out.
- **Responsive:** wide table on phones without a card fallback.
- **Priority:** **P0**

### 8. Rounds — `RoundsPanel`, `RoundPhaseBadge`
- **Purpose:** round lifecycle control.
- **Strengths:** explicit phase badge.
- **UX:** destructive/irreversible steps (publish, re-pair) need stronger consequence framing.
- **Hierarchy:** current round should dominate; historical rounds should recede.
- **Priority:** **P1**

### 9. Results & Standings — `components/standings`, `final-results`
- **Purpose:** enter results, show standings, tiebreaks, crosstable.
- **Strengths:** rich tiebreak support.
- **Visual:** dense numeric data without guaranteed tabular figures; crosstable readability on small screens.
- **UX:** result entry speed is the key metric — needs one-tap/one-key entry with optimistic update.
- **A11y:** table semantics and sort announcements to verify.
- **Priority:** **P0** (result entry) / P1 (crosstable responsive)

### 10. Payments — `payment-collection.tsx`, `components/payment/{verification,reports,settings}`
- **Purpose:** collect, verify, refund, report.
- **Strengths:** clear separation of verification, reporting and settings; proof uploader and QR panel exist.
- **Visual:** many statuses (unpaid, awaiting verification, paid, failed, refunded, reupload) without a unified badge system.
- **UX:** verification is a repetitive review task — needs a queue with proof preview and approve/reject in one view.
- **A11y:** proof images need alt text and zoom; amounts need consistent formatting/alignment.
- **Priority:** **P1**

### 11. WhatsApp / Notification Center — `_authenticated/notifications.tsx`, `components/notifications/center/*`
- **Purpose:** history, delivery dashboard, send message, settings, templates.
- **Strengths:** newest surface, five-tab structure is coherent; Send Message has a live preview.
- **Visual:** dashboard metrics and history table use their own spacing/typography choices.
- **UX:** delivery failures need clearer retry affordances; template state (approved/pending) needs the shared badge system.
- **Responsive:** the send/preview two-column layout needs a defined mobile order.
- **Priority:** **P2**

### 12. Events — `events.index.tsx`, `events.$id.tsx`, `events_.$id.registration.tsx`
- **Purpose:** event-level container above tournaments.
- **UX:** relationship between Event and Tournament is not visually obvious; duplicated registration surfaces (event-level and tournament-level) risk confusion.
- **Priority:** **P1**

### 13. Public tournament pages — `t.$slug.tsx`, `t.$slug.index.tsx`, `t.$slug.print.tsx`, `event.$slug.tsx`
- **Purpose:** players and spectators view pairings, standings, results.
- **Strengths:** dedicated print route; export menu; realtime hooks.
- **Visual:** strongest place for brand expression, currently mixed with app styling.
- **UX:** on-phone scanning of pairings/standings by players is the dominant use case — needs "find me" search and large type.
- **SEO/head:** each public route needs unique metadata (verify per route).
- **Priority:** **P1**

### 14. Public registration — `register.event.$slug.tsx`, `register.$token.tsx`, `status.$token.tsx`
- **Purpose:** player-facing sign-up and status.
- **Strengths:** dedicated branded surface tokens; status page by token.
- **UX:** long single-page form (554 lines) — needs sectioning, progress, and clear payment step transitions.
- **A11y:** error summary and field association critical here (non-expert users on phones).
- **Priority:** **P0** (conversion-critical mobile form)

### 15. Auth & Settings — `auth.tsx`, `settings.tsx`, `admin.staff.tsx`, `admin.audit.tsx`
- **Purpose:** sign-in, org/user settings, staff and audit administration.
- **Visual:** `admin.staff.tsx` (907 lines) is the largest screen; likely dense and under-structured.
- **UX:** settings need consistent section pattern and immediate-vs-save semantics for switches.
- **Priority:** **P2**

### 16. Mobile layouts (cross-screen)
- No bottom navigation for event-critical destinations; workspace sidebar patterns dominate.
- Dense tables lack stacked-card fallbacks across tournaments, players, pairings, standings, payments.
- Dialog-heavy flows (check-in, pairing edit, bulk actions) instead of bottom sheets.
- **Priority:** **P0**

---

## Top priorities (P0 summary)

1. Mobile-first rework of the **event-running surfaces**: check-in, pairings, result entry (stacked cards, sheets not dialogs, 44px targets, bottom navigation).
2. **Tournament dashboard hierarchy** — surface the current round, phase, and the single next action.
3. **Dense tables have no mobile fallback** across participants, pairings, standings, payments.
4. **Result entry speed** — keyboard-first on desktop, one-tap on mobile, optimistic updates.
5. **Public registration form** on mobile — sectioning, error handling, payment step clarity.

---

## P0 findings → where the guidelines answer them

Each audit P0 must map to a concrete, written rule. Verified mapping:

| P0 finding | Concrete guidance | Location |
| --- | --- | --- |
| Event-running surfaces are dialog-heavy and not mobile-first | Dialog tiering (reversible → optimistic + undo; sheets instead of dialogs on touch); check-in defined as one screen with scanner + search; mobile action area component; bottom navigation | COMPONENT_GUIDELINES §Confirmation dialog, §Check-in control, §Mobile action area · RESPONSIVE_GUIDELINES adaptation matrix · WORKFLOW_COVERAGE "During" |
| Tournament dashboard lacks a next-action hierarchy | Tournament status header (context bar) and Next-action panel defined as components with anatomy and ordering rules; "obvious next action" is P0 criterion #2 | COMPONENT_GUIDELINES §Tournament status header, §Next-action panel · DESIGN_PRIORITIES |
| Dense tables have no stacked mobile fallback | Player row and Pairing row defined with explicit mobile card anatomy; declared column priority per table; horizontal scroll restricted to crosstables with a frozen first column | COMPONENT_GUIDELINES §Player row, §Pairing row · RESPONSIVE_GUIDELINES adaptation matrix |
| Result entry isn't keyboard-first/optimistic | Result-entry control spec: key bindings, Enter-advances, optimistic with rollback, conflict state, correction via the same control, zero animation | COMPONENT_GUIDELINES §Result-entry control · ANIMATION_GUIDELINES no-animation registry |
| Public registration is a long unsectioned mobile page | Sectioned form with progress and explicit payment step, inline errors with focus-to-first-invalid and an error summary, sticky save lifting above the keyboard | WORKFLOW_COVERAGE "Before" · UI_GUIDELINES Forms · ACCESSIBILITY_GUIDELINES Form errors |

Additional P0-adjacent gaps that the foundation now covers explicitly: correction paths for every operational action, offline/queued state as a shared component, bulk scope ("select all matching filters") and per-item failure reporting, and preflight checks before round generation.
