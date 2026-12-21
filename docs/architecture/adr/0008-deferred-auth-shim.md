# ADR 0008: Deferred Full Authentication with Minimal Server-Side Shim

- Status: Accepted
- Date: 2026-07-29

## Context

The approved roadmap placed Phase 4 (Authentication + Organizations) before Phase 5 (Player Management). The user has re-ordered execution to start feature work (players, tournaments, rounds, results, standings, pairing engine) before delivering the full auth experience (Google OAuth, org switcher, invites, admin UI).

The applied schema (migrations 0001–0009) makes every row in `clubs`, `players`, `tournaments`, and all downstream tables reachable only through RLS policies that call `public.is_org_member(organization_id, …)`. Without an authenticated user with at least one `organization_members` row, no organizer feature can read or write anything. Loosening RLS to sidestep this would violate ADR-0005 and rule 6.

## Decision

Ship the smallest possible auth surface that keeps every organizer feature behind authenticated, RLS-scoped access:

1. Email/password only (no Google, magic link, or password reset UI in this shim).
2. A single `_authenticated/` layout route (`ssr:false`) guards every organizer surface.
3. **Server-side** `ensureOrganization()` server function (idempotent) creates the caller's default organization + owner membership on first call. The client never inserts into `organizations` or `organization_members` directly.
4. `getCurrentOrganization(context)` server helper returns the caller's active organization as **metadata** (`{ id, name, kind, role }`), not a bare id. Every organizer service function calls it. Multi-org support (later) only changes the resolution strategy inside this helper — service-layer signatures stay the same.

### Bootstrap requires a SECURITY DEFINER RPC

RLS lets a user insert an org where `owner_id = auth.uid()`, but the `organization_members` insert policy requires an existing admin of the org. A new org has no admins, so the caller cannot insert their own owner-membership row from a user-scoped client. No service-role key is configured, and adding one just to bootstrap orgs would enlarge the server-side trust surface unnecessarily.

Instead, migration `0010_bootstrap_default_org.sql` adds one `SECURITY DEFINER` function `public.bootstrap_default_org(_name text)` that atomically creates the org + owner-membership when the caller has none. It is:

- Idempotent — returns the caller's existing membership when one already exists.
- Scoped — always uses `auth.uid()`; cannot spoof another user.
- Additive — no policy or grant is loosened; `security definer`, `search_path = public`, granted only to `authenticated`.

Treated as a bug fix (missing bootstrap path for the reordered plan), documented here and in `DATABASE_DESIGN.md`.

## What full Phase 4 will still add

- Google OAuth via the Lovable broker.
- Organization switcher (multi-org, active-org persisted per user).
- Invitations, member roles UI, admin console.
- Password reset / email verification / profile UI.
- Onboarding wizard for naming the default organization.

## Invariants

- Every organizer route lives under `_authenticated/`.
- Every organizer service function is `.middleware([requireSupabaseAuth])`.
- RLS is never disabled or widened.
- The client never writes to `organizations` or `organization_members`.
- No service-role key is required or read by this shim.

## Consequences

- Phase 5 ships with meaningful, RLS-safe behavior.
- Full Phase 4 becomes Phase 4b in the roadmap.
- One small SECURITY DEFINER function enters the schema.
- Multi-org later requires zero service-layer changes.
