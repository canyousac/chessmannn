# ChessManager — Animation Guidelines

Primary reference: `design/skills/emilkowalski-skills/skills/animate/`, `improve-animations/AUDIT.md`, `review-animations/STANDARDS.md`. Adapted for an operational tournament tool. **No animations are to be added to the application from this document alone.**

## The gate — should it animate?

| Frequency in ChessManager | Examples | Decision |
| --- | --- | --- |
| 100+/day | result entry, keyboard shortcuts, search focus, tab switches during a round, check-in scan feedback | **No animation.** Instant state change. |
| Tens/day | row hover, filter chips, pairing row expand | Near-imperceptible only (≤ 150ms, colour/opacity) |
| Occasional | dialogs, drawers, dropdowns, toasts, publishing a round | Standard animation |
| Rare / first-run | onboarding, tournament completion, first registration approved | Delight budget lives here — still restrained |

If motion cannot be labelled with one of: **feedback, spatial consistency, state indication, preventing a jarring change, explanation** — do not build it.

Data an arbiter is reading (standings, pairings, results) must not move for style.

## Tokens

Define once, reuse everywhere (extend existing CSS variables; do not fork):

```css
--ease-out: cubic-bezier(0.23, 1, 0.32, 1);      /* entrances, exits, UI default */
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);  /* on-screen movement */
--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);   /* drawers, sheets */

--duration-press: 120ms;
--duration-fast: 150ms;
--duration-base: 200ms;
--duration-panel: 300ms;
```

`ease-in` is never used on UI. `transition: all` is never used.

## Duration budget

| Element | Duration |
| --- | --- |
| Button press | 100–160ms |
| Tooltip / small popover | 125–200ms |
| Dropdown / select / menu | 150–250ms |
| Dialog | 200–250ms |
| Drawer / bottom sheet | 300–400ms |
| Toast enter/exit | 200–300ms |
| Anything else in-app | ≤ 300ms |

## Per-pattern rules

**Entrance** — `opacity: 0` + `scale(0.96)` or a small `translateY(4–8px)`, `ease-out`. Never `scale(0)`, never a pure fade for anchored elements.

**Exit** — faster than entry (≈ 0.8×), `ease-out`, same properties. Never keep the user waiting on a disappearance.

**Hover** — background/border/colour only, ≤ 150ms, gated behind `@media (hover: hover) and (pointer: fine)`. No hover scaling or shadow growth.

**Press** — `scale(0.97)` on `:active`, 120ms, on every pressable surface including table row action buttons and mobile cards.

**Focus** — ring appears instantly. No animated focus ring.

**Modal** — overlay fade 150ms; panel scale 0.96→1 + opacity 200ms `ease-out`; centred origin (modals are exempt from trigger-origin).

**Drawer / sheet** — `translate(100%)`→0 over 300–400ms with `--ease-drawer`. Drag must use a spring so it retargets on interruption; dismiss on velocity (`|distance| / elapsedMs > ~0.11`), not distance alone; rising friction at boundaries instead of a hard stop.

**Dropdown / popover / tooltip** — scale from the trigger via `transform-origin`; 150ms `ease-out`.

**Toast** — CSS **transitions**, never keyframes, so a stack retargets while items are added or removed mid-flight. Slide + fade only.

**Loading** — spinners rotate `linear`; skeletons use a slow opacity pulse, not a travelling shimmer; nothing appears before 300ms.

**Success feedback** — prefer the state itself changing (row turns "checked in", badge flips to Paid) with a 150ms colour transition, plus a toast. Reserve checkmark-draw animations for rare moments (tournament completed, all payments verified).

**Page transitions** — none. Route changes in an operational tool must feel instantaneous. Only the public event/registration pages may use a short 200ms fade for above-the-fold content.

**Table interactions** — no animation on sort, filter, paginate, or scroll. Allowed: 150ms fade when a row is removed, 150ms background transition on row hover/selection, expand/collapse of a detail row via height (accordion exception) with `ease-in-out`.

**Stagger** — only for rare first-render lists (onboarding, results reveal on public pages), 30–80ms per item, never blocking interaction.

## Performance rules
- Animate `transform` and `opacity` only (`clip-path` sanctioned; `height` tolerated for accordions).
- No `transition: all`; no animating `width`/`top`/`margin`.
- Use CSS for predetermined motion (it survives a busy main thread while data loads), springs/JS only for gesture-driven motion.
- Do not drive child transforms from a CSS variable on a parent.
- Keep transition-time `blur()` under 20px.

## Reduced motion

```css
@media (prefers-reduced-motion: reduce) {
  /* keep opacity/colour transitions, remove translation and scaling */
}
```

Reduced motion means **gentler, not zero**: state changes still transition in colour/opacity so they stay legible. Drawers and dialogs appear with a fade and no travel. Any "live" pulse indicator stops entirely. In JS, branch on `useReducedMotion()` and drop transform values rather than disabling the component.

## Review bar
Any future animation PR is reviewed against `review-animations`: justified, frequency-appropriate, `ease-out`, sub-300ms, correct origin, interruptible, GPU-only, reduced-motion handled, asymmetric enter/exit, cohesive with a crisp dashboard personality.

## Explicit no-animation registry

These ChessManager surfaces animate **nothing** beyond an instant colour/opacity change of state. This list is normative; adding motion here requires an explicit decision to overrule this document.

| Surface | Rationale |
| --- | --- |
| Result entry (all states, desktop and mobile) | 100+/day, keyboard-driven; any motion is latency. |
| Check-in confirmation and its counter | One-handed, repeated, must be instantaneous and unmissable. |
| Pairing list render, sort, re-pair, publish | Data being read by an arbiter must not move. |
| Standings and crosstable, including rank changes | Rank movement animation misleads and slows reading. |
| Status badge state changes | Colour transition only (150ms). No morph, pop, or pulse. |
| Table sort, filter, paginate, column show/hide | Structural, high frequency. |
| Route changes inside the authenticated app | Operational tools must feel instantaneous. |
| Bottom navigation tab switches | High-frequency destinations. |
| Anything triggered by a keyboard shortcut | Shortcut users are optimising for speed. |
| Numbers and counters (participants, results in, revenue) | No count-ups, ever. |
| Bulk action bar appearance | Appears instantly on first selection; no slide-in delay before the count is readable. |
| Offline/queued indicators | Must not pulse; static, legible state. |

Where motion *is* allowed (dialogs, drawers, dropdowns, toasts, tooltips, the rare completion moment), it must remain interruptible and sub-300ms, and its removal must never break comprehension — if deleting the animation makes the interface worse, the underlying layout is wrong, not the animation budget.
