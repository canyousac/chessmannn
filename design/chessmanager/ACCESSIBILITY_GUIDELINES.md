# ChessManager — Accessibility Guidelines

Target: WCAG 2.2 AA. Accessibility is part of "done" for every redesigned surface.

## Keyboard navigation
- Every interactive element is reachable and operable by keyboard, in visual order. No positive `tabindex`.
- Result entry, pairing publication, and check-in search must be fully keyboard-driven (arbiters are keyboard users).
- Provide shortcuts for the highest-frequency actions (`/` focus search, `Enter` confirm, `Esc` cancel) and document them in a help sheet. Shortcut-triggered UI never animates.
- Skip link to main content on every page.
- No keyboard traps other than intentional dialog/drawer focus traps.

## Focus states
- `:focus-visible` ring is always visible, single consistent style, never removed without replacement.
- Contrast of the focus indicator ≥ 3:1 against adjacent colours, verified on dark surfaces and coloured buttons.
- Focus moves into a dialog/drawer on open (least-destructive control) and returns to the trigger on close.
- After deleting a row, focus moves to a sensible neighbour, not to `<body>`.

## Semantic HTML
- Real `<button>`, `<a>`, `<table>`, `<th scope>`, `<form>`, `<fieldset>`, `<nav>`, `<main>`, `<h1>`–`<h3>`.
- One `<h1>` per page; heading levels never skip.
- Lists are lists; tabular data is a table (not a grid of divs).
- ARIA only where semantics are missing — never to patch a wrong element.

## Screen readers
- Every control has an accessible name; icon-only buttons carry `aria-label`.
- Dynamic regions announce: search result counts, save confirmations, validation summaries, and live round/check-in counters use `aria-live="polite"`; errors use `assertive`.
- Loading states expose `aria-busy`; skeletons are `aria-hidden` with a text alternative.
- Tables announce sort state (`aria-sort`) and selection count.
- Status badges convey meaning in text, not colour alone.

## Colour contrast
- Body and secondary text ≥ 4.5:1; large text and UI boundaries ≥ 3:1.
- Status colours must pass contrast in both themes, including soft badge variants.
- Never encode status only in hue — pair with text and/or shape. Consider deuteranopia for the success/warning/error trio.

## Form errors
- Errors are inline, adjacent to the field, associated via `aria-describedby`, with `aria-invalid` set.
- On submit failure, focus the first invalid field and render a summary listing the errors with in-page links.
- Error text describes the fix ("Enter a phone number with country code"), not just the failure.
- Never rely on colour or a red border alone.

## Labels
- Every input has a visible, persistent label. Placeholders are never labels.
- Required fields are marked in text as well as with an asterisk; optional fields may be marked "(optional)" instead — pick one convention.
- Grouped controls (radios, checkbox sets) use `<fieldset>`/`<legend>` or a labelled group role.

## Buttons
- Names describe outcomes ("Publish round 4"), not "OK"/"Submit".
- Disabled buttons are avoided where the reason is not obvious; prefer enabled with validation feedback.
- Loading state keeps the accessible name and sets `aria-busy`.

## Dialogs
- `role="dialog"` with `aria-modal`, labelled by the title and described by the body.
- Focus trapped, background inert, `Escape` closes (with a dirty-form guard), focus restored.
- Confirmation dialogs state consequences in text, not only in the button colour.

## Menus
- Radix/Base UI menu semantics with arrow-key navigation, type-ahead, `Escape` to close, focus restored.
- Menu items are buttons with descriptive names; destructive items say what they delete.
- Submenus are avoided on touch; use a sheet instead.

## Reduced motion
- Honour `prefers-reduced-motion: reduce` everywhere movement exists: drop translation/scale, keep opacity and colour transitions so state changes stay legible.
- Stop any pulsing "live" indicators; auto-advancing carousels are not used at all.
- Reduced motion must never remove essential feedback.

## Touch targets
- Minimum 44×44px effective target, including table row actions and result buttons; 8px minimum spacing between adjacent targets.
- Destructive controls are separated from frequent ones on touch.
- Nothing essential is hover-only; long-press actions always have a visible alternative.

## Verification checklist per screen
1. Tab through: order sensible, focus always visible, no traps.
2. Operate the primary workflow with the keyboard alone.
3. Screen-reader pass on headings, labels, table semantics, live announcements.
4. Contrast check both themes.
5. 200% zoom and 320px width without loss of content or function.
6. Reduced-motion pass.
