# System Architecture

Status: Living document. Update whenever architecture changes. Paired with ADRs under `docs/architecture/adr/`.

## 1. Purpose

Blitzing (web) is a multi-user application for managing Swiss-system chess tournaments, ported from the open-source PyQt6 desktop app of the same name. This document describes the target architecture; the Python source is a functional reference only.

## 2. High-Level Architecture

```
Browser (React + Vite + Tailwind + shadcn/ui)
      │
      │  TanStack Router / Query
      │  createServerFn RPC (typed)
      ▼
TanStack Start server runtime  ── SSR / server functions / server routes
      │
      │  @supabase/supabase-js (auth-scoped or publishable)
      ▼
Supabase (Postgres + Auth + Storage + Realtime)
```

- **Frontend**: React 19, TypeScript, Vite 7, Tailwind v4, shadcn/ui, TanStack Router + Query.
- **Server**: TanStack Start server functions (`createServerFn`) for app-internal RPC and server routes (`src/routes/api/public/*`) for external HTTP.
- **Data**: Supabase Postgres. Row Level Security on every table. UUID primary keys.
- **Auth**: Supabase Auth via Lovable Cloud (email/password + Google).
- **Realtime**: Supabase Realtime channels for `rounds`, `pairings`, `results`.
- **Deployment**: GitHub → Vercel; Supabase is managed.

## 3. Boundaries and Trust

| Layer | Trust | Responsibilities |
|---|---|---|
| Browser | Untrusted | UI state, pairing *proposal* via engine, form validation (zod). |
| Server function | Trusted | Authorization, invariant validation, persistence, audit logging. |
| Postgres + RLS | Enforced | Last line of defence; policies scoped to `organization_members` and `is_public`. |

Server is always the source of truth. See `ADR-0002: server owns pairings`.

## 4. Runtime Modules

- `src/routes/` — file-based routes (public + `_authenticated/`).
- `src/lib/pairing/` — pure TypeScript pairing engine, modular.
- `src/lib/tiebreaks/` — pure tiebreak calculators.
- `src/services/<domain>/` — server functions, one folder per domain (organization, club, player, tournament, round, pairing, result, standing, history).
- `src/components/` — reusable UI (shadcn primitives + composed components).
- `src/hooks/` — data hooks wrapping server functions with TanStack Query.
- `src/integrations/supabase/` — generated clients; do not hand-edit.

## 5. Data Flow: Round Lifecycle

```
Organizer clicks "Generate pairings"
   ↓
Client pairing engine proposes RoundData
   ↓
useServerFn(savePairings)({ data: proposal })
   ↓
Server: authorize → validate invariants → INSERT round + pairings (tx)
   ↓
Realtime broadcast → spectators update
   ↓
Organizer enters results → server records → history_log
   ↓
Round completed → standings recomputed on read (never stored)
```

## 6. Non-Goals (v1)

- No Edge Functions.
- No server-rendered PDFs (browser print CSS only).
- No FIDE/CFC federation live lookups.
- No offline / desktop parity.

## 7. References

- `docs/PROJECT_STATUS.md` — current engineering status (start here)
- `docs/DATABASE_DESIGN.md`
- `docs/PAIRING_ENGINE.md`
- `docs/IMPLEMENTATION_PLAN.md` — historical engineering record
- `docs/architecture/adr/`
