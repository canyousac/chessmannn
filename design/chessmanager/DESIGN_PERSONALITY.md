# ChessManager — Design Personality

The character the interface must project. This is not decoration guidance; it is a filter applied to every visual decision.

## The intended character

ChessManager should feel like **instrument software for people running a real event**: professional, calm, precise, efficient, trustworthy, information-rich, modern, restrained.

| Trait | What it means concretely |
| --- | --- |
| Professional | Neutral surfaces, hairline borders, no marketing devices inside the app. Reads like arbiter/tournament software, not a landing page. |
| Calm | Nothing moves unless the user caused it. No pulsing, no attention-grabbing colour except real problems. Maximum two accent colours visible per screen. |
| Precise | Everything aligns to one grid and one spacing scale. Tabular numerals. Boards, scores and ratings line up column-wise across every row. |
| Efficient | Fewest steps, fewest clicks, no modal where inline works, keyboard paths on desktop. |
| Trustworthy | State is always shown and always current; destructive consequences are spelled out; nothing silently changes under the user. |
| Information-rich | Dense by design: compact rows, real tables, multiple facts per row. Density is achieved with typography and alignment, never with shrunken text. |
| Modern | Current, quiet craft: crisp type, restrained radii, real focus states, optimistic UI. |
| Restrained | If an element does not answer "what is this / what state / what next", it is removed. |

## What it must never feel like

Playful · overly animated · flashy · overly rounded · generic SaaS · AI-generated · visually noisy.

Concrete bans:

- Purple/indigo gradients, glassmorphism, glow, neon accents, coloured shadows.
- Emoji or illustrative icons as status carriers.
- Oversized pill radii on cards or tables (radius scale of DESIGN_SYSTEM §4 is the maximum).
- Hero cards, marketing testimonials, or feature-tour banners inside the authenticated app.
- Bouncing numbers, count-ups, confetti, animated charts on load.
- Three-badge rows, rainbow status palettes, more than one accent hue per screen.
- Default Inter/Poppins with a centred purple hero — the "AI-generated" tell.
- Decorative dividers, drop shadows on flat cards, background patterns behind data.

## Where personality is allowed to come from

In descending order of preference: **hierarchy → typography → spacing and alignment → composition → precise interaction feedback → colour → motion.**

If a screen looks bland, the fix is stronger hierarchy and better type, not added ornament.

Permitted expression:
- A distinctive, well-set type scale with weight-driven hierarchy.
- Deliberate density: pairing sheets and standings that look authoritative because they are perfectly aligned.
- One confident accent used only for the primary action and the live state.
- Craft in the small things: instant press feedback, correct focus rings, tables that never shift.
- Board/colour (white–black) notation rendered as precise, chess-native marks rather than generic dots.

## Where brand may be louder

Only on public and pre-login surfaces: marketing pages, the public event/tournament page, and public registration. Even there: type and photography over gradients, and never at the cost of scanning speed on a phone.

## Personality review questions

Ask on every redesigned surface:
1. Would an arbiter trust this screen with a live round?
2. Could a screenshot of this be mistaken for a generic AI-generated SaaS dashboard? If yes, the hierarchy is too weak or the decoration too high.
3. Does anything move that the user did not initiate?
4. Is there any element that exists only to look nice?
