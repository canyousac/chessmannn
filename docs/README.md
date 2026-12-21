# Blitzing — Documentation

Start with [`PROJECT_STATUS.md`](./PROJECT_STATUS.md): it is the single
engineering entry point and states where the project stands right now. Product
direction lives in the Business Roadmap (maintained externally), which is
authoritative for what to build next. Where documentation and implementation
disagree, the implementation is the source of truth and the discrepancy is
recorded in `PROJECT_STATUS.md`.

## Top-level

- [`PROJECT_STATUS.md`](./PROJECT_STATUS.md) — current engineering status: health, production systems, guarantees, active phase, next-session checklist.
- [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md) — high-level architecture, boundaries, runtime modules.
- [`DATABASE_DESIGN.md`](./DATABASE_DESIGN.md) — entities, indexes, RLS, grants, migration discipline.
- [`PAIRING_ENGINE.md`](./PAIRING_ENGINE.md) — pairing module layout, invariants, USCF rules, tiebreaks, parity tests.
- [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) — historical engineering record: what each completed phase delivered.

## Decisions

- [`architecture/adr/`](./architecture/adr/) — Architecture Decision Records. Numbered, append-only.

## Validation

- [`validation/PAIRING_VALIDATION_REPORT.md`](./validation/PAIRING_VALIDATION_REPORT.md) — Phase 16.1.1 real-tournament validation of the Dutch Swiss engine: corpus, FIDE checklist results, open colour-criterion defects, performance, production readiness score.

## Rules for maintaining docs

1. Every schema change updates `DATABASE_DESIGN.md` in the same commit as the migration.
2. Every service/API change updates `IMPLEMENTATION_PLAN.md` in the same commit as the code.
3. Every significant design decision lands as a new ADR before or with the implementing code.
4. Never rewrite an accepted ADR — supersede it with a new one.
