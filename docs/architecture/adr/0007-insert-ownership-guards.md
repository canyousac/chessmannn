# ADR 0007: INSERT Ownership Attribution Guards

Date: 2026-07-29
Status: Accepted

## Context

Original Phase-3 INSERT policies verified that the caller had write access to the parent scope (organization or tournament) but did not pin the ownership column to `auth.uid()`. A malicious or buggy client with write access could then attribute rows to another user:

- `tournaments.owner_id` — could be set to any user id.
- `results.recorded_by` — could be set to any user id, breaking audit non-repudiation.

## Decision

Migration `20260729000900_indexes_and_insert_guards.sql` tightens both INSERT policies with additional `WITH CHECK` clauses:

- `tournaments` INSERT: `owner_id = auth.uid() AND (is_org_member OR admin)`.
- `results` INSERT: `recorded_by = auth.uid() AND can_write_tournament(...)`.

Both are enforced at the database, not just the service layer, so any client bypassing the API still cannot spoof attribution.

Same migration also adds supporting indexes on FK columns identified during Phase 3 review:
`tournaments(owner_id)`, `rounds(bye_player_id)`, `results(recorded_by)`, `player_round_state(opponent_id)`.

## Consequences

- Server functions that insert `results` must set `recorded_by` to the authenticated user id (not null, not another user).
- Server functions that create `tournaments` must set `owner_id` to `auth.uid()`; the API should never accept an owner override from client input.
- Admin backfills through `service_role` bypass RLS and are unaffected.
