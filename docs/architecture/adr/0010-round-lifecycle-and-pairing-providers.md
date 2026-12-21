# ADR 0010: Derived Round Lifecycle and Pluggable Pairing Providers

- Status: Accepted
- Date: 2026-07-29

## Context

Phase 7 introduces the round management workflow with a six-phase lifecycle:
`pending → generated → editable → published → in_progress → completed`.

The deployed schema stores only four states in the `round_status` enum
(`pending`, `paired`, `in_progress`, `completed`) plus `rounds.published_at`.
Extending the enum would be a schema change, which project rules forbid absent
a genuine bug.

The phase also needs pairings before the Dutch Swiss engine exists.

## Decision

1. **The lifecycle is derived, not stored.** `deriveRoundPhase()` in
   `src/services/round/rounds.schema.ts` maps `(status, published_at,
   pairing_count, has_manual_edits)` onto the six UI phases:

   | Phase       | status        | published_at | notes                    |
   | ----------- | ------------- | ------------ | ------------------------ |
   | pending     | `pending`     | null         | no pairings              |
   | generated   | `paired`      | null         | no `is_manual` pairings  |
   | editable    | `paired`      | null         | at least one manual edit |
   | published   | `paired`      | set          | locked                   |
   | in_progress | `in_progress` | set          | results accepted         |
   | completed   | `completed`   | set          | frozen                   |

   The same predicates (`isRoundLocked`, `canPublish`, `canUnpublish`,
   `canStart`, `canComplete`, `canEnterResults`) run client-side for UX and are
   re-checked in every server function for authority, consistent with ADR-0002.

2. **Locking.** Published, in-progress and completed rounds reject pairing
   writes, regeneration and deletion. Undo-publish clears `published_at` and is
   refused once any result exists for the round.

3. **Pairing providers are an interface.** `src/lib/pairing/types.ts` defines
   `PairingProvider`; `src/lib/pairing/index.ts` holds the registry keyed by
   `tournaments.pairing_system`. Every system currently resolves to
   `PlaceholderProvider` (rating-ordered pairing, lowest eligible player takes
   the bye). `DutchSwissProvider`, `RoundRobinProvider` and `ManualProvider`
   plug into the same registry later.

4. **The UI never learns the provider.** Provider selection and the
   `provider_id` on a proposal stay server-side; the client only reads persisted
   pairings.

## Consequences

- No schema migration for Phase 7.
- Adding a real engine is a registry change plus a provider module; no route,
  component or service signature changes.
- `generated` vs `editable` is inferred from `pairings.is_manual`, so a manual
  edit that restores the original pairing still reports `editable`. Accepted.
- Standings and tiebreaks remain out of scope; results are stored as raw facts
  only (ADR-0003).
