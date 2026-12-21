# ADR 0006: Migration File Ordering and Granularity

Date: 2026-07-29
Status: Accepted

## Context

Supabase applies migrations in filename order. We need predictable, reversible, review-friendly migrations.

## Decision

- One purpose per migration file.
- Filenames: `YYYYMMDDHHMMSS_<slug>.sql`.
- Each file: header comment stating purpose + a commented `-- Down:` section.
- Every `CREATE TABLE` in `public` is followed by explicit `GRANT`s before `ENABLE ROW LEVEL SECURITY` and policies.
- No sample data seeded — enums are the only reference data.
- Phase 3 files live under `db/migrations/` for review; they are copied to `supabase/migrations/` when the operator is ready to apply.

## Consequences

- Migrations are reviewable in isolation.
- Rollback is manual but documented.
