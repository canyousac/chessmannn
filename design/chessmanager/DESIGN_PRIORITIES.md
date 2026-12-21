# ChessManager — Design Priorities

The single tie-breaker document. When two guidelines conflict, the higher priority wins — always, without discussion.

```
P0  Operational usability      Can the organizer finish the task, fast, under pressure?
P1  Information hierarchy      Is the next action and current state obvious at a glance?
P2  Responsive behaviour       Does it work one-handed on a 360px phone in a hall?
P3  Accessibility              Keyboard, focus, contrast, semantics, announcements.
P4  Interaction polish         Feedback, optimistic updates, restrained motion.
P5  Decorative refinement      Gradients, illustration, brand expression.
```

**Hard rule:** a lower-priority concern may never degrade a higher one.
Concretely, and non-negotiably:

- No animation may delay a P0 action. If motion adds latency to result entry, check-in, or pairing publication, delete the motion.
- No visual breathing room may push the primary action below the fold on a 360×640 screen.
- No brand styling may reduce text or status contrast below the P3 thresholds.
- No "cleaner" layout may hide a status, count, or destructive consequence that an organizer needs to see.
- No responsive simplification (P2) may remove a P0 action from mobile — mobile gets the same capability, differently laid out.
- Accessibility (P3) beats polish (P4): if an animated or hover-only affordance cannot be made keyboard-operable, it is replaced, not shipped.

## What "P0 operational usability" means here

A change is P0-compliant when all ten hold:

1. **Fast scanning** — the answer to "what is the state of this tournament/round/player?" is readable in under two seconds without scrolling.
2. **Obvious next action** — exactly one promoted action per surface, labelled with its outcome ("Publish round 4"), never a row of equal-weight buttons.
3. **Minimal navigation** — no event-critical action is more than two taps/clicks from the tournament screen. Nothing critical lives only inside a nested tab of a dialog.
4. **Keyboard efficiency (desktop)** — result entry, check-in search, and registration triage are completable without touching the mouse; type → Enter → next.
5. **Touch efficiency (mobile)** — primary controls in the thumb zone, ≥ 44px, ≥ 8px apart, no hover dependency, no precision drag required.
6. **Low cognitive load** — one decision per screen region; no more than one badge per concept per row; no jargon without the number beside it.
7. **Clear status** — every entity shows its state as text + colour + (where dense) shape; counts are always "done / total".
8. **Bulk actions** — anything an organizer might do to 20 players must be doable to 20 players in one operation, with a per-item result report.
9. **Safe destructive actions** — never the default focus target, never adjacent to a frequent control, consequence named in words, count stated exactly.
10. **Quick correction** — every operational action is reversible in place: re-enter a result, undo a check-in, revert an approval. Reversal is at most as many steps as the original action.

## Priority per surface

| Surface | Dominant priority | Note |
| --- | --- | --- |
| Check-in, pairings, result entry, round control | P0 | Mobile-first. Polish budget ≈ zero. |
| Tournament dashboard, dashboard "Now" queue | P0 → P1 | Hierarchy is the feature. |
| Participants, registration inbox, payments | P1 → P0 | Bulk + triage speed. |
| Tournament creation/configuration, settings | P1 → P3 | Long forms; correctness over speed. |
| Public tournament pages | P1 → P2 | Player scanning on phones. |
| Public registration | P0 → P3 | Conversion-critical, non-expert users. |
| Marketing / auth / empty first-run | P5 permitted | The only place decoration earns its space. |

## Recommended redesign order

Derived from the audit's P0 list and this hierarchy. One surface per task, presentation-only.

1. **Foundation** — motion + density tokens, shared status-badge system, focus ring, touch-target enforcement (fixes X1, X2, X3, X6, X7).
2. **Tournament dashboard** — context bar, state block, next-action hierarchy.
3. **Result entry + pairings** — keyboard-first desktop, one-tap mobile cards, optimistic updates, correction path.
4. **Check-in** — single-screen scanner + search, sheets instead of dialogs, live counter, offline queue.
5. **Participants / player management** — stacked mobile rows, bulk bar, select-all-matching.
6. **Registration inbox** — list + detail drawer triage, keyboard shortcuts, batch approve with undo.
7. **Public registration form** — sectioning, inline errors, explicit payment step.
8. **Public tournament pages** — "find me" search, large type, standings/pairings scanning.
9. **Tournament creation/configuration** — sectioned form, sticky save, unsaved guard.
10. **Payments, notifications, events, settings/admin** — apply the established system.

Steps 2–4 are the event-running core; nothing later should start before they are done.
