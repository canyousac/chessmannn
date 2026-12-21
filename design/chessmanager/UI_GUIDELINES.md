# ChessManager — UI Guidelines

General rules for composing screens. Optimised for organizers performing repeated actions under time pressure during a live event.

## Visual hierarchy
- One page title, one primary action, per screen. Everything else is secondary or ghost.
- Order every screen: identity (what tournament/round) → state (live? pending items?) → work (the table/list) → secondary tools.
- Live/blocking state (round in progress, 12 registrations awaiting approval) appears above the fold, not buried in a tab.
- Group by meaning, separate with space first, a divider second, a card third. Never a card just to hold one number.

## Spacing & alignment
- Use the spacing scale only (DESIGN_SYSTEM §3).
- Single left alignment axis per column of content; labels, values, and inputs share it.
- Numbers right-aligned, tabular. Text left-aligned. Never centre body text in the app.
- Vertical rhythm: 24 between sections, 16 between fields, 8 within a group.

## Information density
- App tables default to a **compact** row height (36–40px desktop); a comfortable toggle may be offered on pairing/result screens used on projectors.
- Show real data, not padded placeholders. Truncate with ellipsis + tooltip, never wrap names into three lines in a table.
- Avoid pagination for < 200 rows; prefer virtualised scroll with a sticky header.

## Cards
- A card is a boundary around related content, not a decoration. Border + surface, no shadow.
- Structure: title (h3), optional description, content, optional footer actions aligned right (mobile: full-width stacked).
- Never nest a card in a card. Use a section heading and dividers instead.

## Tables
- Real semantic `<table>` with `<th scope>`; sticky header; zebra off, hairline dividers on.
- Column order: identity → status → key data → derived data → row actions (last, right-aligned).
- Row actions: ≤ 2 inline icon buttons plus an overflow menu. Row click opens detail; action buttons stop propagation.
- Sorting indicators are explicit; the sorted column keeps its header emphasised.
- Selection: checkbox column first, header checkbox selects the page, a bar reports "N selected" with bulk actions.
- Empty, loading, and error states render **inside** the table body, keeping headers stable.

## Forms
- One column. Two columns only for genuinely paired short fields (date/time, city/country).
- Label above the input, always visible. Placeholder is an example, never a label.
- Helper text under the field; error replaces helper text and is announced.
- Validate on blur and on submit — not on every keystroke. Never disable submit to express validation; submit and show errors, focusing the first invalid field.
- Destructive/irreversible form actions require typed or explicit confirmation.
- Long forms (create tournament, registration form builder) use sections with sticky save bar; unsaved-changes guard on navigation.

## Navigation
- Persistent workspace sidebar on desktop; current section clearly marked with surface + weight, not only colour.
- Breadcrumb or back affordance whenever inside a tournament context; the tournament name is always visible.
- Never more than two nesting levels in the sidebar.

## Tabs
- Tabs switch views of the same entity; they never act as a wizard.
- Tab labels are nouns, ≤ 2 words. Tab state lives in the URL so it is shareable and survives refresh.
- Overflowing tabs scroll horizontally on mobile with edge fade — never wrap to two rows, never collapse into a select unless > 7 tabs.

## Filters
- Inline filter bar above the table; active filters shown as removable chips with a "Clear all".
- Filters persist in the URL. Result count updates immediately and is announced.
- Default filters must be visible — never silently hide data.

## Search
- One search input per screen, top-left of the toolbar, with a leading icon and clear button.
- Debounce 200–250ms, search across the fields users actually type (name, rating, phone, registration number).
- Never blank the table while searching; keep old rows with reduced opacity and show a subtle inline indicator.

## Dropdowns / menus
- Anchored to the trigger, scale from the trigger origin, elevated surface, `md` shadow.
- Destructive item last, separated, in `destructive` colour.
- Menus are for actions; selects are for values. Never mix.

## Dialogs
- For decisions that must block: destructive confirmations, unrecoverable steps, short focused forms.
- Not for: long forms (use a dedicated route), multi-step wizards (use a route), simple confirmations that can be undone (use optimistic action + undo toast).
- Title states the outcome ("Delete round 3?"), body states the consequence, primary button repeats the verb ("Delete round").
- Escape and overlay click close; focus trapped and restored.

## Drawers / sheets
- Right-side drawer on desktop for detail inspection without losing table context (registration detail, player detail).
- Bottom sheet on mobile for actions and pickers, with a grab handle and swipe-to-dismiss.
- Drawers are non-destructive contexts; anything irreversible still confirms.

## Tooltips
- Only for icon-only controls and truncated text. Never for essential information.
- 300–500ms delay on first hover, instant for subsequent siblings in the same toolbar.
- Never on touch-only surfaces — provide a visible label instead.

## Toasts (sonner)
- Bottom-right desktop / top mobile. One line, ≤ 60 characters, verb-first ("Round 4 published").
- Success 3s, error persists until dismissed with a retry action where applicable.
- Bulk operations report totals ("18 players checked in, 2 failed") with a link to the failures.
- Never use a toast for information the user must act on immediately — use inline state.

## Empty states
Three parts: what this list is, why it is empty, and the single action that fills it. Icon optional and small. Different copy for "nothing yet" vs "nothing matches your filters" (the latter offers "Clear filters").

## Loading states
- < 300ms: nothing.
- Table/list: skeleton rows matching the real row height and column layout (never a shimmer wall).
- Action in progress: the triggering button shows a spinner and keeps its label and width.
- Never block the whole page for a partial refresh; never show a spinner where optimistic UI is possible (result entry, check-in).

## Error states
- Field errors inline. Section errors in a bordered `destructive-soft` block with a retry.
- Errors say what failed and what to do next; no raw error codes in the primary sentence (allow a "details" disclosure).
- Network/offline uses the existing offline surface pattern, showing which actions are queued.

## Confirmation states
- Reversible → do it, then toast with Undo.
- Irreversible and low-impact → dialog with a clear verb.
- Irreversible and high-impact (delete tournament, permanent player delete, refund) → dialog requiring typed confirmation and naming the consequences.

## Destructive actions
Never the default focus target, never adjacent to a frequent action, always `destructive` styling, always last in a menu, always with a named consequence.

## Bulk actions
- Selection bar appears anchored to the table (sticky bottom on mobile), never a floating card that hides rows.
- Show the count, allow "select all matching filters" explicitly and separately from "select page".
- Bulk destructive actions confirm once with the exact count. Results are reported per-item with a failure list.
