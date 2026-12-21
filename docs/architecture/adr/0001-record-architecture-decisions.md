# ADR 0001: Record Architecture Decisions

- Status: Accepted
- Date: 2026-07-29

## Context

Blitzing is being ported from a PyQt6 desktop app to a React + Supabase web app. The project will accumulate architectural decisions across many phases (schema, auth, pairing engine, services, realtime). Without a written record, decisions get re-litigated and drift from the code.

## Decision

Use Architecture Decision Records (ADRs), stored under `docs/architecture/adr/`, one file per decision, numbered sequentially. Every significant architectural decision — new subsystem, changed contract, non-obvious trade-off — gets an ADR before or in the same change that implements it.

ADR format:

```
# ADR NNNN: Title
- Status: Proposed | Accepted | Superseded by ADR-XXXX
- Date: YYYY-MM-DD

## Context
## Decision
## Consequences
```

## Consequences

- Adds a small documentation cost to each architectural change.
- Provides a canonical, versioned trail of *why* the code looks the way it does.
- New contributors (human or AI) can align with prior decisions without reverse-engineering.
