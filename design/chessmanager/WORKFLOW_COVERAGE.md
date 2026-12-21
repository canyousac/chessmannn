# ChessManager — Tournament Workflow Coverage

Design rules organised by the organizer's actual timeline rather than by component. Every row states the surface, the design rule that governs it, and the mobile answer. If a workflow step has no defined mobile answer, it is not designed yet.

Legend for the "Owner" column: DS = DESIGN_SYSTEM, UI = UI_GUIDELINES, C = COMPONENT_GUIDELINES, R = RESPONSIVE_GUIDELINES, A11Y = ACCESSIBILITY_GUIDELINES, AN = ANIMATION_GUIDELINES.

---

## Before the tournament (desktop-dominant, correctness over speed)

| Step | Design rule | Mobile answer | Owner |
| --- | --- | --- | --- |
| Tournament creation | Sectioned form (Identity → Format → Schedule → Registration → Publication), one column, sticky save bar, section jump list on desktop, unsaved-changes guard. Timezone shown explicitly next to every date-time. | Sectioned accordion; one section visible at a time; sticky Save above the safe area. | UI, C, R |
| Tournament configuration | Settings grouped by lifecycle impact: *safe now*, *safe before round 1*, *locked after round 1*. Locked settings show why, not just a disabled control. | Same grouping, single column, no side-by-side. | UI, C |
| Registration setup / form builder | Builder is desktop-first and may say so; must render a truthful mobile preview of the player form. | Preview only — editing the builder on a phone is out of scope and must be stated in the empty state. | R |
| Registration intake | Inbox shows *pending* as the dominant number ("14 awaiting approval / 212 total"), not a total-only tile. | Stacked triage cards: name + status on line 1, category/rating/paid on line 2, Approve as the leading action. | UI, C |
| Participant management | Real table, declared column priority, sticky header, virtualised scroll under 200 rows instead of pagination. Row click opens a detail drawer; the table keeps its scroll position. | Stacked player rows; select mode toggle for bulk; sticky search. | UI, R, C |
| Payment status | Payment state uses the shared payment badge map (DS §2). Verification queue is separate from the player list; each row shows amount, method, and proof access in one glance. | Card row: player, amount, badge, one primary verify action; proof opens in a full-screen sheet. | DS, C |
| Player edits | Inline edit for single fields (seed, rating, category) with optimistic save; a drawer, not a dialog, for full record edits. Never a dialog for a one-field change. | Field sheet with a single input and a full-width Save. | UI, C |
| Bulk operations | Selection bar anchored to the table (sticky bottom on mobile) showing exact count; "select page" and "select all N matching filters" are distinct actions; results reported per item with a failure list and a retry-failed action. | Same bar, sticky above the safe area, primary bulk action full width. | UI, C |

## During the tournament (mobile-first, speed dominates everything)

| Step | Design rule | Mobile answer | Owner |
| --- | --- | --- | --- |
| Check-in | One screen: scanner and manual search coexist, never separate dialogs. Persistent counter "146 / 212 checked in". Result of each scan is announced and shown for ≥ 1.5s without blocking the next scan. | The primary mobile surface: full-height scanner, search one tap away, undo on the last check-in, offline queue indicator with pending count. | R, C, A11Y |
| Attendance / no-shows | Attendance state is a first-class filter, not a hidden tab. Marking a no-show is reversible in one tap. | Segmented filter chips (All / Checked in / Not in / No-show) above a stacked list. | C |
| Round generation | Preflight block before pairing: unchecked players, unpaid, withdrawn, odd count / bye assignment — each with a jump link. Pairing is an explicit, named action with its consequences stated. | Same preflight as a stacked checklist; primary action full width at the bottom. | UI, C |
| Pairings review | Pairing row is a defined component (C §Pairing row): board · white player+rating · result control · black player+rating. Board numbers and ratings are tabular. Unpublished vs published is unmistakable. | One pairing per card, board number leading, both players stacked, result control full width beneath. | C, R |
| Board / player assignment | Manual reassignment is direct manipulation on desktop (edit board number inline or swap), with the affected boards highlighted until confirmed. Every manual override is visibly marked on the row. | Swap via a sheet listing candidate boards; no drag-and-drop on touch. | C, R |
| Result entry | Highest-frequency action in the product. Desktop: keyboard-first — focus a board, type `1` / `=` / `0` / `+` / `-`, Enter commits and advances to the next unresolved board; no animation, no dialog, no page reload. Mobile: three large segmented buttons per pairing, one tap, optimistic, no confirmation. | Segmented 1-0 / ½-½ / 0-1 control, ≥ 44px, full-width, tap changes state immediately. | C, AN, A11Y |
| Round progression | The round's completion state is always visible as "38 / 40 results in"; the next action ("Close round 4", "Pair round 5") appears only when it is legal, and states what it does. | Sticky bottom action bar with the same single action. | UI, C |
| Corrections | Any result, check-in, bye, or forfeit is correctable in place by repeating the original interaction. Corrections show a subtle "edited" marker and are never punished with a re-confirmation dialog unless standings are already published. | Identical interaction; long-press is never the only way to correct. | UI |
| Organizer actions from mobile | Bottom navigation exposes Tournament · Pairings · Check-in · Results · More during a live event. Every event-critical action is reachable in ≤ 2 taps, works one-handed, and survives a dropped connection with a queued-action indicator. | This *is* the mobile answer. | R |

## After the tournament

| Step | Design rule | Mobile answer | Owner |
| --- | --- | --- | --- |
| Results | Final results are read-only by default with an explicit "Reopen round" escape hatch that names the consequence for standings. | Stacked result rows, score leading. | UI |
| Standings | Rank · player · score always visible; tiebreaks are secondary and expandable. Tabular numerals, no row movement animation. | Rank + name + score line, expandable tiebreak detail; "find me" search pinned. | R, C |
| Tournament completion | A completion summary confirming what is now final and what is published; the only place in the app where a rare, restrained success moment is permitted (AN "rare" tier). | Same, single column. | AN |
| Participant information | Player detail drawer showing entry, payment, check-in, per-round results and final placement in one scroll — no tab hunting. | Full-screen sheet with the same order. | C |
| Public tournament information | Player/spectator surface: large type, "find me" search, pairings and standings scannable in one thumb scroll, print/projector view for the hall, unique page metadata. | The default design target for these pages. | R, UI |

---

## Coverage rule

A redesign task for any surface above is not complete until its row's rule, its mobile answer, and its correction path are all demonstrably implemented.
