# ChessManager — Design System Foundation

This document defines the **structure** of the design system. Exact final values (font family choice, hue values) are ratified in the redesign phase. Nothing here is applied to the application yet.

The current implementation already exposes semantic tokens in `src/styles.css` (`--background`, `--card`, `--muted-foreground`, `--success`, `--warning`, `--info`, `--destructive`, sidebar tokens, plus event-registration surface tokens). The system below **extends that structure** rather than replacing it — no parallel token system.

---

## 1. Typography

### Families
| Role | Family |
| --- | --- |
| UI / body | One neutral grotesque sans (system stack fallback). Candidates to ratify: Inter Tight, Geist, IBM Plex Sans. Not Inter-default, not Poppins. |
| Display / marketing + public event pages | Existing `--font-display` (Plus Jakarta Sans) may stay scoped to public pages only. |
| Numeric / data | Same family used with **tabular figures** (`font-variant-numeric: tabular-nums`), or a mono for board numbers. |

### Scale
| Token | Size / line-height | Weight | Use |
| --- | --- | --- | --- |
| `display` | 32/40 | 600 | Public event hero only |
| `h1` | 24/32 | 600 | Page title (one per screen) |
| `h2` | 20/28 | 600 | Section title |
| `h3` | 16/24 | 600 | Card title |
| `body` | 14/20 | 400 | Default UI text |
| `body-strong` | 14/20 | 500 | Emphasis inside body |
| `secondary` | 13/18 | 400 | Supporting metadata |
| `label` | 12/16 | 500, +0.01em | Form labels, table headers |
| `caption` | 11/16 | 400 | Timestamps, helper text |
| `data` | 14/20 tabular | 500 | Scores, ratings, board no., money |

Rules:
- Never below 11px. Never more than three sizes visible in one card.
- Weight carries hierarchy before size does.
- All numeric columns use `data` with tabular figures so digits align vertically.
- Line length in prose blocks capped at ~72ch.

---

## 2. Colour system

Semantic-only. Components never use raw hex/Tailwind palette utilities (`text-white`, `bg-slate-800`). All values in `oklch`, defined for light and dark.

### Core roles
| Token | Meaning |
| --- | --- |
| `background` | App canvas |
| `surface` (`card`) | Default panel |
| `surface-elevated` (`popover`) | Popovers, dropdowns, dialogs, sticky bars |
| `border` | Hairlines, table dividers, input borders |
| `foreground` | Primary text |
| `muted-foreground` | Secondary text |
| `subtle-foreground` | Muted/disabled text (new; to add) |
| `primary` / `primary-foreground` | Primary action |
| `secondary` | Neutral action surface |
| `accent` | Hover/selected surface |
| `success`, `warning`, `destructive`, `info` (+ `-foreground`) | Feedback |
| `ring` | Focus ring |

Each feedback role also needs a **soft** variant for badge backgrounds (`success-soft`, etc.) so badges are not solid saturated blocks in dense tables.

### ChessManager domain states
Domain state colours map onto the feedback roles — they do not introduce new hues.

| Domain | State → role |
| --- | --- |
| Tournament | draft → muted · scheduled → info · live → success (with pulse-free dot) · paused → warning · completed → neutral/foreground · cancelled → destructive |
| Registration | pending → warning · approved → success · waitlisted → info · rejected → destructive · withdrawn → muted |
| Payment | unpaid → muted · awaiting verification → warning · paid/verified → success · failed → destructive · refunded → info · reupload requested → warning |
| Check-in | not checked in → muted · checked in → success · late → warning · no-show → destructive |
| Player | active → foreground · bye → info · withdrawn → muted · unpaired → warning · archived → subtle |
| Pairing | unpublished → muted · published → info · result pending → warning · result recorded → success · forfeit → destructive |
| Round | not started → muted · in progress → success · results pending → warning · completed → neutral |

Rule: colour is never the sole signal — every state badge carries text, and where space is tight, an icon shape too.

---

## 3. Spacing

4px base. Allowed steps only:

`0 · 2 · 4 · 6 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64`

| Context | Value |
| --- | --- |
| Icon ↔ label | 6–8 |
| Inside form control | 8 vertical / 12 horizontal |
| Between form fields | 16 |
| Card padding (desktop) | 20–24 |
| Card padding (mobile) | 16 |
| Between cards / sections | 24 |
| Page gutters | 16 mobile / 24 tablet / 32 desktop |
| Dense table cell | 8 vertical / 12 horizontal |

---

## 4. Radius

Base `--radius: 0.625rem` already exists. Keep the scale small and consistent:

| Token | Use |
| --- | --- |
| `sm` | Badges, chips, checkboxes, small inputs |
| `md` | Buttons, inputs, selects |
| `lg` | Cards, popovers, dropdowns |
| `xl` | Dialogs, drawers, sheets |
| `full` | Avatars, status dots, pills |

Never mix two radii on nested elements more than one step apart.

---

## 5. Shadows

Shadows indicate **elevation above the page**, nothing else.

| Level | Use |
| --- | --- |
| none | Cards, table rows, sections, inputs — use `border` instead |
| `sm` | Sticky headers / bottom action bars once content scrolls under them |
| `md` | Dropdowns, popovers, tooltips, comboboxes |
| `lg` | Dialogs, drawers, mobile sheets |

Never: shadow on hover to fake interactivity (use `accent` background), coloured shadows, glow effects, or shadow plus border plus ring on the same element.

---

## 6. Icons

- One set only (lucide-react, already in use). No mixed icon families.
- Sizes: 14px inline with body text, 16px default in buttons/menus, 20px in nav/toolbars, 24px only in empty states.
- `stroke-width: 1.75–2`, optically centred with the text baseline via flex alignment, never via manual margins.
- Icons are decorative by default (`aria-hidden`) unless they are the only content, in which case an `aria-label` is required.
- Icon-only buttons need a tooltip **and** an accessible name.
- Never use an icon to mean a status the badge system already covers.

---

## 7. Focus states

- Focus is always **visible** — `:focus-visible` only, never `outline: none` without a replacement.
- Single style everywhere: 2px `ring` colour ring + 2px background-coloured offset. No per-component variations.
- Focus ring must be visible on all surfaces, including inside dark tables and coloured buttons.
- Dialogs/drawers trap focus and restore it to the trigger on close.
- Tables: roving focus across rows; Enter opens, Space selects.
- Never move focus on hover, and never scroll-jack focus.

---

## 8. Implementation notes (Step 4 — global foundation)

The foundation is implemented additively in `src/styles.css`; no existing token
was redefined and no screen was restyled.

Decisions ratified during implementation:

- **Font family** — no new webfont was introduced. UI keeps the existing
  `--font-sans` stack; `--font-display` (Plus Jakarta Sans) stays scoped to
  public/marketing surfaces. A grotesque swap, if wanted, is a later isolated change.
- **Type scale** — exposed as opt-in utilities (`type-h1`, `type-h2`, `type-h3`,
  `type-body`, `type-body-strong`, `type-secondary`, `type-label`, `type-caption`,
  `type-data`, `tabular`) so redesigned screens adopt it screen by screen.
- **Soft feedback variants** — `success-soft`, `warning-soft`, `destructive-soft`,
  `info-soft`, `neutral-soft` alias the existing `--bg-*` scales rather than adding hues.
- **Subtle text** — `subtle-foreground` added as the fourth text step (disabled/archived).
- **Elevation** — exactly three levels: `shadow-elevation-sm|md|lg`. Cards and rows use borders.
- **Motion** — `--ease-out`, `--ease-in-out`, `--ease-drawer`, and
  `--duration-press|fast|base|panel`; a `press` utility (scale 0.97 / 120ms) for
  pressable surfaces. Reduced motion collapses duration and removes travel/scaling globally.
- **Focus** — one global `:focus-visible` treatment: 2px ring colour outline, 2px offset.
- **Touch targets** — `--target-min: 44px` (`--target-min-desktop: 32px`) plus a
  `target-touch` utility.
- **Status system** — `src/lib/design/status.ts` is the single domain→tone map
  (tournament, registration, payment, player, check-in, pairing, round, result),
  rendered by `src/components/common/StatusBadge.tsx`. `StatusPill` now delegates
  to it. Components must not define their own status colours.
