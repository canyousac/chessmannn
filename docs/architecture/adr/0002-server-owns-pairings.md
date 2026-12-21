# ADR 0002: Server is the Source of Truth for Pairings

- Status: Accepted
- Date: 2026-07-29

## Context

The Python reference app is single-user; pairings are computed and stored locally. On the web, multiple organizers may act on the same tournament, spectators consume state in realtime, and the browser is untrusted.

The pairing engine is being ported to TypeScript so it can run in the browser for instant feedback and offline-friendly UX. Naïvely, the client could compute pairings and POST the result to be stored verbatim.

## Decision

The client-side pairing engine is a *proposer only*. Every pairing proposal is validated by a server function (`services/pairing/pairings.functions.ts → savePairings`) before persistence. The server rejects proposals that violate any invariant in `src/lib/pairing/validation.ts`:

1. All player ids belong to the tournament and are active.
2. No duplicate player across boards.
3. Unique board numbers.
4. No repeated opponent unless config permits.
5. At most one bye; bye player is eligible.
6. Round number matches tournament state.
7. Tournament and target round are in valid statuses.

The invariant module is shared between client (for fast UX) and server (for authority).

## Consequences

- Server function code duplicates some validation the client already ran — accepted cost.
- Malicious or bugged clients cannot corrupt tournament state.
- Manual pairing edits and future alternative engines (round-robin, external tools) all go through the same validator.
