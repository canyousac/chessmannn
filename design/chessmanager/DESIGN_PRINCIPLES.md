# ChessManager — Design Principles

ChessManager is a professional tournament-management SaaS used by arbiters and organizers under time pressure, often standing in a playing hall with a phone in one hand. The interface is a working tool, not a showcase.

Source of craft standards: `design/skills/emilkowalski-skills/` (Emil Kowalski design-engineering skills), adapted here. Where the skills speak about consumer delight, we translate that budget into *operational confidence*.

## The ten principles

### 1. Clarity before cleverness
Every screen answers three questions immediately: what am I looking at, what state is it in, what can I do next. If a visual device does not help answer one of those, it is decoration and should be removed.

### 2. Speed is a feature
Organizers repeat the same actions dozens of times per round: pair, enter results, check in, approve. Frequent paths must be reachable in the fewest interactions, must not animate (see ANIMATION_GUIDELINES), and must never block on a modal that could be inline.

### 3. Information density is respected, not feared
A pairing sheet, a standings table, and a registration inbox are dense by nature. Prefer tighter row heights, real tables, and multiple columns over airy marketing spacing. Density is achieved with typography and alignment, not by shrinking everything.

### 4. Strong visual hierarchy
One primary action per view. One H1 per screen. Status is communicated by a consistent, small set of tokens — never by ad-hoc colors. Secondary metadata recedes with weight and color, not with tiny illegible text.

### 5. Professional, not generic
No purple/indigo gradients on white, no oversized hero cards inside the app, no emoji as status. The product should read like arbiter software: neutral surfaces, deliberate accent use, sharp data typography.

### 6. Consistency is a contract
The same concept looks the same everywhere: a "paid" badge in the payment inbox is identical to a "paid" badge on a registration row. New patterns require retiring an old one, not adding a parallel one.

### 7. Mobile is a first-class organizer surface
Check-in, pairings, and result entry happen on phones. Touch targets ≥ 44px, primary actions reachable by thumb, tables degrade to scannable rows — never to horizontal scroll as the only option.

### 8. Accessible by default
Keyboard operability, visible focus, contrast, and semantic HTML are part of "done", not a later pass. Arbiters use keyboards heavily for result entry.

### 9. Purposeful interaction feedback
Every action acknowledges itself within 100ms: pressed state, optimistic row update, or a toast. Silence after a click is the worst failure mode in an event tool.

### 10. Minimal but high-quality motion
Motion is used for feedback, spatial continuity, state legibility, and preventing jarring changes — never for decoration. High-frequency and keyboard-initiated actions get no animation at all. When in doubt, delete the animation.

## Anti-patterns (explicitly rejected)

- Animated dashboards where numbers bounce or count up on every load.
- Full-page skeleton shimmer for data that returns in under 300ms.
- Dialogs used for actions that could be inline or optimistic.
- Colour used as the only carrier of status meaning.
- Card-in-card-in-card nesting to create visual interest.
- Different spacing/radius/shadow values invented per feature.

## Governing documents

- Conflicts between any two rules are resolved by **DESIGN_PRIORITIES.md** (P0 operational usability → P5 decorative refinement). Lower priorities never degrade higher ones.
- The intended character of the product is defined in **DESIGN_PERSONALITY.md**.
- Coverage of the actual organizer timeline (before / during / after the tournament) is defined in **WORKFLOW_COVERAGE.md**; a surface is not designed until its row there has a rule, a mobile answer, and a correction path.
