# Feedback builder — FormsLab parity checklist

Reference: https://github.com/Ryczko/FormsLab (MIT, Copyright (c) 2022 Konrad Ryczko).
Patterns are adapted into native ChessManager components; no FormsLab code, branding or service is used at runtime.

| FormsLab feature | ChessManager status |
| --- | --- |
| Inline editable title in header | Done — `FeedbackBuilder` header |
| Templates (Blank, Product Review, Product Abandonment) | Done — Blank, Post-event, Event review, Why players leave (`src/lib/feedback/templates.ts`); warns before replacing unsaved work |
| Display options modal: Display title, One question per step, Hide progress bar | Done — stored in `display_options` (form + frozen per version) |
| Display options: Accent color | Not implemented — free colors would bypass the light/dark theme tokens |
| Preview (eye) button | Done — renders the participant form with current unsaved edits; nothing is submitted |
| Compact collapsible question blocks (icon, label, required, reorder, delete) | Done |
| Add new block picker (Text, Choice, Rating, Emoji) | Done — plus native types: long text, multiple choice, dropdown, yes/no, section heading |
| Emoji block | Done — stored as `single_choice` with `config.display = "emoji"`; the server validates it like any choice |
| Choice options editing and ordering | Done |
| Rating | Done — scale 3–10, low/high labels, stars or numbers style |
| Drag-and-drop reordering | Up/down buttons only (keyboard accessible, no new dependency) |
| Advanced settings: logic jumps (branching) | Not implemented — the server requires every required answer on the published version, so branching would need a server change |
| Shared preview/public rendering | Done — `PublicFeedbackForm` / `FeedbackQuestion` used by both |

## Block type mapping

| FormsLab | Stored type | Config |
| --- | --- | --- |
| INPUT | `short_text` | — |
| CHOICE | `single_choice` | `options` |
| RATE | `rating` | `scale`, `display: stars|numbers` |
| EMOJI | `single_choice` | `options` (emojis), `display: emoji` |

## Migration

`db/migrations/20261021000000_feedback_display_options.sql` (additive). Until it is applied, forms still save and publish; display options just fall back to the defaults.
