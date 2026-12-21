# ADR 0004: UUID Primary Keys Everywhere

- Status: Accepted
- Date: 2026-07-29

## Context

The schema will be extended incrementally across many phases and may later interoperate with external systems (federation ids, imports/exports, mobile clients, offline sync). Integer surrogate keys leak ordering, complicate merging, and expose row counts.

## Consequences of alternatives

- `bigserial`: smaller, faster, but leaks information and complicates federated/multi-region merges.
- `uuid v4`: opaque, mergeable, safe to expose in URLs.

## Decision

Every primary key in the `public` schema is `uuid default gen_random_uuid()`. Composite PKs (e.g. `organization_members`) remain composite; component columns are still uuids.

Slugs (`tournaments.slug`) are the human-readable public identifier; ids stay uuid.

## Consequences

- Slightly larger indexes and joins vs bigserial — acceptable at expected scale.
- Safe to expose ids in URLs and API payloads.
- Simplifies future data migrations, imports from the Python app, and cross-org merges.
