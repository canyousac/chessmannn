# ChessManager — Component Guidelines

How shared components should behave. Base layer stays shadcn/ui + Radix in `src/components/ui`; these rules define the ChessManager contract on top. Nothing here is implemented yet.

Each entry: purpose · hierarchy · states · interaction · accessibility · mobile · motion.

---

## Buttons
- **Purpose:** trigger an action. Never for navigation between routes (use a link styled as a button only when it truly navigates).
- **Hierarchy:** `primary` (one per view) · `secondary` (neutral surface) · `outline` · `ghost` (toolbars, row actions) · `destructive` · `link`.
- **States:** default, hover, active, focus-visible, disabled, loading (spinner replaces leading icon, label and width preserved).
- **Interaction:** disabled buttons must be explainable — prefer enabled + validation message. Loading blocks re-submission.
- **A11y:** real `<button>`, accessible name always, `aria-busy` while loading.
- **Mobile:** min 44px height; primary actions full-width in sheets and forms.
- **Motion:** `transform: scale(0.97)` on `:active`, 100–160ms `ease-out`. No hover scaling.

## Inputs
- Label above, helper below, error replaces helper. Leading icon optional, trailing action (clear, reveal, unit) allowed.
- States: default, hover, focus, filled, invalid, disabled, read-only.
- `inputMode`/`type` correct for phone, email, number, rating — critical on mobile.
- A11y: `<label for>`, `aria-invalid`, `aria-describedby` for helper/error.
- Motion: border/ring colour transition 120ms `ease`. No layout shift when an error appears — reserve the message line.

## Selects
- Use native-feeling Radix select for ≤ 15 options; combobox with search above that.
- States mirror inputs; selected item marked with a check, not just colour.
- Keyboard: type-ahead, arrows, Home/End, Escape closes and restores focus.
- Mobile: full-width bottom sheet list, 44px rows.
- Motion: 150ms `ease-out`, scale 0.96→1 from the trigger origin.

## Checkboxes
- Purpose: multi-select and boolean settings. Always paired with a clickable label.
- Support indeterminate for "select all" headers.
- Hit area ≥ 40px including the label; the visual box stays 16px.
- Motion: check mark 120ms `ease-out`; no bounce.

## Radio buttons
- For 2–5 mutually exclusive options that benefit from being visible (pairing system, tiebreak preset). More than 5 → select.
- Arrow keys move within the group; the group has a `<fieldset>`/legend or `role="radiogroup"` with a label.

## Switches
- Only for settings that apply **immediately** (notification channel on/off). If a save step is required, use a checkbox.
- Label states the thing, not the state ("Email notifications", not "Enable/Disable").
- Motion: knob translate 150ms `ease-out`; the track colour transitions with it.

## Cards
- Container for related content. Border, surface, `lg` radius, no shadow.
- Clickable cards: whole surface is one target, `accent` background on hover (desktop pointer only), focus ring on the card.
- Mobile: 16px padding, footers stack.

## Tables
- Semantic table, sticky header, compact rows, tabular numerals, right-aligned numbers.
- States: loading skeleton rows, empty, filtered-empty, error, row-busy (row dimmed with inline spinner in the action cell).
- Keyboard: header sort buttons are real buttons; row-level actions reachable in DOM order; selection with Space.
- Mobile: transform to stacked row cards (identity + status on line 1, key data line 2, actions in an overflow menu). Horizontal scroll only for genuinely tabular exports like crosstables, with a sticky first column.
- Motion: none on sort/filter/paginate. Row removal may fade 150ms to avoid a jump.

## Badges
- Purpose: state at a glance. Soft background + readable foreground + text label, `sm` radius, 11–12px, 500 weight.
- One badge per concept per row; do not stack three badges in a table cell — collapse into the most important plus a tooltip.
- A11y: text carries meaning; colour is redundant reinforcement.
- Motion: none.

## Status indicators
- Dot + label for live/persistent states (round in progress, tournament live).
- Dot is 6–8px, uses the domain state role from DESIGN_SYSTEM §2.
- No pulsing animation except a single, subtle "live" indicator, and it is disabled under reduced motion.

## Tabs
- View switching for one entity; URL-synced; underline or pill (choose one, use it everywhere).
- Keyboard: arrow keys move, Home/End jump, activation follows focus on desktop, manual on mobile.
- Mobile: horizontally scrollable strip with edge fade, active tab scrolled into view.
- Motion: indicator slides 200ms `ease-in-out`; panel content does not animate.

## Dropdown menus
- Actions only. Grouped with separators, destructive last.
- Keyboard fully operable, type-ahead supported, Escape restores trigger focus.
- Mobile: convert to a bottom sheet when the menu has > 4 items.
- Motion: 150ms `ease-out`, `scale(0.96)` + opacity, `transform-origin` at the trigger.

## Dialogs
- Blocking decisions and short focused forms only.
- Structure: title, description, content, footer (cancel left/secondary, primary right; mobile stacks with primary on top).
- Focus trapped, first focus on the least destructive control, restored on close, `Escape` closes unless the form is dirty (then confirm).
- Mobile: full-width sheet anchored to the bottom, safe-area padded.
- Motion: overlay fade 150ms; panel `scale(0.96)`→1 + opacity, 200ms `ease-out`, centred origin (modals are exempt from trigger-origin).

## Drawers
- Detail inspection and side workflows without losing context.
- Desktop right side, 420–560px; mobile bottom sheet with handle, swipe-to-dismiss with velocity-based dismissal.
- Focus trapped; body scroll locked; supports deep-linking where the drawer holds a record.
- Motion: `translateX/Y(100%)`→0, 300–400ms, `cubic-bezier(0.32, 0.72, 0, 1)`; drag uses a spring so it stays interruptible.

## Toasts (sonner)
- Feedback for completed background/async actions. One at a time preferred; stack max 3.
- Success auto-dismiss 3s; errors persist with an action. Undo toasts persist 6–8s.
- A11y: polite live region; errors assertive; dismiss reachable by keyboard.
- Motion: transitions (not keyframes) so stacking retargets mid-flight.

## Tooltips
- Icon-only buttons, truncated text, keyboard shortcut hints.
- Never contains interactive content or essential info; not shown on touch.
- Motion: 125–150ms `ease-out`, `scale(0.96)`, origin at trigger; subsequent tooltips in the same group appear instantly.

## Pagination
- Only when a dataset genuinely exceeds virtualised scrolling comfort or when server paging is required.
- Show range and total ("41–60 of 312"), page size selector, and keep the scroll position at the table top on change.
- Never animate page changes.

## Date/time controls
- Native input on mobile; popover calendar on desktop with a typed-entry field.
- Always show the timezone for tournament-critical times; store UTC, display local with an explicit label.
- Ranges use a single control with start/end, validating end ≥ start inline.

## Search
- Leading icon, clear button, 200–250ms debounce, `Escape` clears, `/` focuses on desktop (no animation on that shortcut).
- Results announce their count; no content jump while typing.

## Filters
- Chips for active filters, popovers for multi-value pickers, URL-synced, "Clear all" always present when any filter is active.
- Mobile: a single "Filters" button opening a bottom sheet with an apply/reset footer and an active-count badge.

## Navigation (desktop)
- Persistent sidebar: workspace switcher, primary sections, tournament context below when inside one.
- Active item uses surface + weight + colour; collapsible to icons with tooltips.
- Motion: sidebar collapse 200ms `ease-in-out`; no motion on item hover beyond background colour.

## Mobile navigation
- Bottom bar for the 4–5 highest-frequency organizer destinations during an event (Tournament, Pairings, Check-in, Results, More).
- Safe-area aware; labels always visible; active state by colour + weight + icon fill.
- Sheets, not new pages, for quick actions; back gesture must never lose unsaved input without a prompt.
- No transition animation between primary tabs — these are high-frequency destinations.

---

# ChessManager domain components

The generic components above are not sufficient for tournament operations. The following patterns are **required** and must exist as shared components, not as per-screen improvisations.

## Player row
- **Purpose:** one participant in any list (participants, registration inbox, check-in, payments).
- **Anatomy (desktop):** select checkbox · seed/№ · name (truncate + tooltip) · rating (tabular) · category/section · state badge · payment badge · row actions.
- **Anatomy (mobile card):** line 1 = name + primary state badge; line 2 = rating · category · secondary state; trailing = one primary action, rest in an overflow sheet.
- **Rules:** maximum two badges per row; ratings and seeds always tabular; the whole row is the click target for detail, action buttons stop propagation; row-busy state dims the row and shows an inline spinner in the action cell — never a global overlay.
- **A11y:** row exposes name + state as one accessible label on mobile cards; selection state announced.
- **Motion:** none except a 150ms background transition and a 150ms fade on removal.

## Status badge system
- One shared component driven by the DESIGN_SYSTEM §2 domain-state map. Feature code passes `{domain, state}`, never a colour.
- Text always present; soft background; `sm` radius; optional 10px leading shape for the success/warning/error trio (colour-blind safety).
- Never invent a per-feature badge; adding a state means extending the map.
- Motion: none, ever — including on state change; the colour transition is 150ms and is the only movement.

## Tournament status header (context bar)
- **Purpose:** the always-visible answer to "which tournament, what phase, what round, what's next".
- **Anatomy:** tournament name · phase badge · round indicator ("Round 4 of 9") · completion counter ("38/40 results") · one primary next action.
- **Behaviour:** sticky and compacted to a single line after scroll; present on every tournament sub-route including mobile; the primary action changes with lifecycle state and is never rendered when illegal (hidden, not disabled-without-reason).
- **Mobile:** two lines maximum; the primary action moves to a sticky bottom bar in the thumb zone.

## Next-action panel
- **Purpose:** the dashboard/tournament "what needs me now" zone, above all analytics.
- **Anatomy:** ordered list of blocking items, each = what · count · one action ("14 registrations awaiting approval → Review"). Maximum five items, ordered by operational urgency, empty state = "Nothing needs you right now".
- **Rules:** never a card grid of vanity metrics; counts are live; each item deep-links straight into the filtered surface.

## Check-in control
- **Purpose:** mark a player present.
- **Anatomy:** a single toggle-style control with three visual states (not checked in · checked in · no-show), plus an undo affordance on the most recent action.
- **Rules:** one tap, optimistic, no confirmation dialog; success feedback is the row state change plus an announced count update; the scanner and manual search live on one screen; queued (offline) actions render a distinct "pending sync" state.
- **Mobile:** ≥ 56px target; feedback visible without scrolling; the counter "146 / 212" is persistent.

## Pairing row
- **Purpose:** one board in a round.
- **Anatomy:** board number (tabular, leading) · white player + rating · result control · black player + rating · status marker (unpublished / published / result recorded / forfeit / bye) · manual-override marker.
- **Rules:** colour (white/black) is shown with a chess-native mark plus text, never colour alone; names truncate, ratings never; bye and forfeit rows are visually distinct from normal boards; the row never reorders while a result is being entered.
- **Mobile:** card with the board number leading and the result control full width beneath both players.

## Result-entry control
- **Purpose:** record 1-0 / ½-½ / 0-1 (plus forfeit variants) — the most frequent action in the product.
- **Desktop:** a keyboard-first field on the row. `1` `=` `0` `+` `-` set the value, `Enter` commits and advances to the next unresolved board, `Esc` reverts the cell, arrow keys move between boards. No dialog. No animation.
- **Mobile:** three-segment control, ≥ 44px per segment, single tap commits optimistically.
- **States:** empty · pending sync · recorded · edited (subtle marker) · conflicted (server disagreed — inline, with the server value shown and a one-tap resolve).
- **Rules:** always optimistic with rollback on failure; never blocks the next board; corrections use the identical control.

## Bulk action bar
- **Purpose:** operate on many rows.
- **Anatomy:** exact count ("18 selected") · scope switch ("Select all 212 matching filters") · up to three primary bulk actions · overflow · clear selection.
- **Rules:** anchored to the table (desktop) / sticky above the safe area (mobile), never floating over rows; destructive bulk actions confirm once with the exact count; result reporting is per item with a failure list and "Retry failed".

## Confirmation dialog (destructive)
- **Tiering:** reversible → no dialog, act + undo toast · irreversible low-impact → dialog with a verb ("Delete round 3") · irreversible high-impact (delete tournament, refund, publish final standings) → typed confirmation naming the entity.
- **Content:** title = outcome, body = consequence in one sentence including counts ("42 recorded results will be deleted"), primary button repeats the verb.
- **Rules:** destructive control is never the initial focus target; cancel is always one keystroke (`Esc`).

## Mobile action area
- **Purpose:** the standard home for primary actions on touch.
- **Rules:** a sticky bottom region, safe-area padded, holding exactly one primary full-width action plus at most one secondary; it lifts above the on-screen keyboard; it never covers the last row of a list (list gets matching bottom padding); destructive actions never live here.

## Filter bar
- **Anatomy:** segmented state chips for the dominant dimension (e.g. check-in state) · multi-value popovers for the rest · active-filter chips with individual remove · "Clear all" whenever any filter is active · live result count.
- **Rules:** URL-synced at all breakpoints; defaults are visible, never silent; mobile collapses everything except the dominant chips into one "Filters" sheet with an active-count badge and Apply/Reset.

## Search
- **Rules:** one per screen, `/` focuses on desktop, 200–250ms debounce, `Esc` clears, count announced, previous results stay visible (dimmed) while typing.
- **Domain:** searches name, rating, registration number, phone, and board number where the surface has boards. Public tournament pages add a persistent "find me" search that scrolls to and highlights the matching row.

## Empty, loading, error, offline (shared set)
- One shared component family used by every list: `nothing-yet` · `no-matches` (offers Clear filters) · `loading` (skeleton rows matching real row height) · `error` (cause + retry) · `offline` (queued action count + what will sync).
- No feature may hand-roll its own variant.
