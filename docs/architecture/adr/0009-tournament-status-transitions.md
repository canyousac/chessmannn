# ADR 0009: Tournament Status Transitions

- Status: Accepted
- Date: 2026-08-05

## Context

`tournaments.status` is a Postgres enum (`draft | registration | running | finished | archived`) with no DB-side transition constraint. Phase 6 exposes status changes in the UI, so the service layer must decide which transitions are legal to prevent organizers rolling a running tournament back to `draft` or skipping over `running` into `finished`.

## Decision

Enforce transitions in the service layer (`updateTournament`) via a small state machine helper `isValidStatusTransition(from, to)` in `src/services/tournament/tournaments.schema.ts`:

- `draft <-> registration` (bidirectional; organizers can reopen registration).
- Forward-only for the rest: `registration -> running -> finished -> archived`.
- Same-status writes are allowed (no-op).
- Any other transition throws before the update reaches Postgres.

RLS remains the authorization gate; this ADR only governs valid state sequencing. `service_role` bypasses are unaffected.

## Consequences

- One canonical helper; UI dropdowns disable illegal targets by consulting the same function.
- Extending the state machine (e.g. reopening a `finished` event) is a single-file change.
- No migration required.