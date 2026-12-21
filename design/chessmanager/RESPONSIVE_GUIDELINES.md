# ChessManager — Responsive Guidelines

The defining constraint: **organizers run live events from a phone**, standing in a hall, one-handed, sometimes on poor networks. The desktop is where setup and analysis happen; the phone is where the event is run.

## Breakpoints

| Name | Range | Primary user |
| --- | --- | --- |
| Mobile | < 640px | Arbiter/organizer during the event; players on public pages |
| Tablet | 640–1023px | Check-in desk, on-site laptop-less staff |
| Desktop | 1024–1439px | Setup, registration review, payments |
| Large desktop | ≥ 1440px | Multi-column analysis, crosstables, projector views |

The public event page keeps its existing `--breakpoint-desk: 1200px` behaviour.

Design mobile-first; every feature must have a defined mobile answer before it ships.

## Navigation
- **Mobile:** bottom bar with the 4–5 event-critical destinations + "More" sheet. Tournament context shown in a compact sticky header with a back affordance.
- **Tablet:** collapsed icon sidebar with tooltips, or the bottom bar in portrait.
- **Desktop:** persistent sidebar with labels.
- **Large:** sidebar plus optional secondary context rail; content never exceeds ~1440px of measured width.

## Tables
- **Mobile:** stacked row cards — identity + status on line 1, key data on line 2, overflow menu for actions. Sticky search/filter bar. Horizontal scroll only for intrinsically tabular data (crosstable, pairing sheet) with a frozen first column and a visible scroll affordance.
- **Tablet:** reduced column set (identity, status, 2–3 key columns).
- **Desktop+:** full columns, compact rows, sticky header, optional density toggle.
- Column priority must be declared per table so hiding is deliberate, not arbitrary.

## Forms
- Mobile: single column, full-width controls, 44px targets, correct keyboards (`tel`, `email`, `numeric`), sticky bottom Save with safe-area padding.
- Tablet/desktop: single column with a max width of ~640px; paired short fields side by side.
- Long forms (create tournament, registration builder) use sectioned steps on mobile and a sectioned scroll with a jump list on desktop.

## Action buttons
- Mobile: one primary action, full-width, in the thumb zone; secondary actions in an overflow. Never place destructive next to primary.
- Desktop: right-aligned in the toolbar/footer.
- Multi-select bulk bars are sticky to the bottom on mobile, anchored to the table on desktop.

## Filters & search
- Mobile: search always visible; filters behind one button opening a bottom sheet with active-count badge and Apply/Reset.
- Desktop: inline filter bar with chips.
- Filter state is URL-synced on every breakpoint.

## Dialogs & drawers
- Mobile: dialogs become bottom sheets, full width, swipe-to-dismiss, safe-area padded; never taller than 90vh with internal scroll and a fixed footer.
- Tablet: centred dialog at ~560px.
- Desktop: centred dialog for decisions, right drawer for detail inspection.

## Tournament information
- Mobile: identity, live status, round number, and the next required action in the first viewport. Settings and metadata collapse into sections.
- Desktop: overview grid with status, participants, rounds progress, and pending items side by side.

## Pairing screens
- Mobile: one pairing per row card — board number leading, both player names with ratings, result control trailing; large tap targets for 1-0 / ½-½ / 0-1; sticky round header; fast scroll for high board counts.
- Tablet: two-column pairing grid.
- Desktop: full table with keyboard-first result entry (type result, Enter moves to the next board) and a projector/print view.

## Check-in screens
- Mobile is the primary surface: full-screen QR scanner with a manual-search fallback one tap away, large confirm feedback, a running counter of checked-in vs expected, and an offline queue indicator.
- Desktop: split view — scanner/search left, live roster right.

## Player lists
- Mobile: searchable stacked cards with status badges, infinite/virtualised scroll, bulk selection via long-press or a select mode toggle.
- Desktop: full table with column sorting and bulk actions.

## Dense data (standings, crosstables, reports)
- Mobile: rank + player + score first; expandable row for tiebreaks. Crosstables use pinch/scroll with a frozen header and first column, plus an explicit "open print view" escape hatch.
- Large desktop: allow wider layouts and side-by-side standings + crosstable.

## General rules
- No fixed pixel heights on containers holding user data; no layout that breaks between 360px and 430px width.
- Test at 360×640, 390×844, 768×1024, 1280×800, 1920×1080.
- Respect safe areas and on-screen keyboards (sticky footers must lift, not cover inputs).
- Never rely on hover to reveal an action that is required on touch.

## Adaptation matrix (normative)

"Responsive" means the specific transformation below, not fluid width. Every pattern must declare its transformation before it ships.

| Pattern | Mobile (< 640) | Tablet (640–1023) | Desktop (≥ 1024) |
| --- | --- | --- | --- |
| Data table | Stacked player/pairing rows; declared column priority; sticky search; no horizontal scroll | Reduced column set (identity, status, 2–3 key columns) | Full compact table, sticky header, density toggle |
| Pairings | One card per board; board number leading; result control full width | Two-column pairing grid | Full table + keyboard result entry + print/projector view |
| Result entry | Three-segment tap control ≥ 44px, optimistic | Same as mobile, two columns | Keyboard-first inline cell, Enter advances |
| Check-in | Full-height scanner + one-tap search + persistent counter + undo | Split scanner/roster | Split view: scanner+search left, live roster right |
| Participant management | Stacked cards, select-mode toggle, sticky bulk bar | Reduced table + inline bulk bar | Full table, drawer detail, bulk bar anchored to table |
| Filters | Dominant chips visible; the rest in one Filters sheet with count badge + Apply/Reset | Inline chips, popovers for multi-value | Full inline filter bar with chips and Clear all |
| Tournament actions | One primary action in a sticky bottom bar; rest in a More sheet | Toolbar with primary + overflow | Toolbar, right-aligned, primary + secondary + overflow |
| Dialogs | Bottom sheet, full width, ≤ 90vh, internal scroll, fixed footer, safe-area padded | Centred dialog ~560px | Centred dialog for decisions only |
| Drawers | Full-height sheet with handle, swipe-to-dismiss (velocity-based) | Right drawer 420px | Right drawer 420–560px, table keeps context |
| Navigation | Bottom bar: Tournament · Pairings · Check-in · Results · More + compact sticky context header | Collapsed icon sidebar (or bottom bar in portrait) | Persistent labelled sidebar + tournament context section |
| Forms | Single column, full-width controls, correct keyboards, sticky Save lifting above the on-screen keyboard | Single column ≤ 640px, paired short fields | Sectioned scroll + jump list + sticky save bar |
| Standings / crosstable | Rank + name + score; expandable tiebreaks; crosstable behind an explicit print/scroll view with frozen header and first column | Reduced tiebreak columns | Full table; large desktop allows standings + crosstable side by side |

### Non-negotiables
- Every pattern has a mobile answer **before** it ships; "desktop only" is allowed exactly once (the registration form builder) and must be stated in its own empty state.
- Capability parity: mobile never loses an action, only re-lays it out.
- Nothing event-critical is behind hover, drag-and-drop, or a submenu on touch.
- Layout must hold from 320px to 1920px with no breakage between 360px and 430px.
