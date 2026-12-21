# ADR 0005: RLS via SECURITY DEFINER Helpers

Date: 2026-07-29
Status: Accepted

## Context

Every table needs RLS. Naive policies self-referencing `user_roles` cause infinite recursion. Cross-table checks (pairings → rounds → tournaments → organization_members) get repetitive and expensive if inlined per table.

## Decision

- Roles live in dedicated `user_roles` — never on `profiles`.
- All cross-table permission checks go through `SECURITY DEFINER` functions with `set search_path = public`:
  - `has_role(_user_id, _role app_role)` — global app roles.
  - `is_org_member(_org_id, _min_role org_role)` — org membership hierarchy (owner > admin > member).
  - `can_read_tournament(_tournament_id)` — org member OR public tournament OR global admin.
  - `can_write_tournament(_tournament_id)` — org member OR global admin.
- Child tables (rounds, pairings, results, player_round_state) delegate via `EXISTS` subqueries to these helpers.
- Anon SELECT granted narrowly, only where `is_public = true`.
- `history_log` has no INSERT/UPDATE/DELETE grant to `authenticated`; only `service_role` writes.

## Consequences

- No recursive policies.
- Single source of truth for permissions.
- Minor indirection cost per row, offset by STABLE SQL inlining.
