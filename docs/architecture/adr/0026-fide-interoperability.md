# ADR-0026 — FIDE tournament interoperability

- Status: Accepted
- Date: 2026-08-05
- Phase: 16.3

## Context

Gambit Pairing must exchange tournament data with FIDE-compatible software
(rating submission, arbiter tooling, migration from other pairing programs)
without touching the pairing engine, round workflow or standings derivation.
Formats differ wildly in shape — TRF is fixed-column and player-centric, JSON
is structured, CSV is tabular — and more will be required later (TRFX, USCF,
ECF).

## Decision

### 1. A canonical document sits between the app and every format

`src/lib/interoperability/common/types.ts` defines `CanonicalTournament`:
tournament metadata, players with FIDE starting rank numbers, rounds with
games, and derived standings. Every provider converts *only* between text and
this document. Adding a format therefore never touches app services.

Canonical documents are produced from the existing public snapshot
(`snapshotToCanonical`) and can be fed back into the unchanged standings and
cross-table engines (`canonicalToStandingsInput`), so nothing about scoring or
tie-breaks is reimplemented here (ADR-0003, ADR-0013).

### 2. One provider interface for all formats

```ts
interface TournamentFormatProvider {
  format; label; extension; mime; capabilities;
  export(document, options): ExportOutcome;
  import(text): ImportOutcome;
  validate(text): ValidationReport;
}
```

Providers are registered in `common/registry.ts`. `capabilities` advertises
what a format actually supports, so a CSV import request fails with a report
instead of a thrown error. TRFX/USCF/ECF are reserved in the format union and
become available by adding a provider file plus one registry entry — the
"future-ready" requirement of the phase.

### 3. Validation is layered, never throwing

- Format layer: fixed-column reads, unknown data identification numbers,
  unreadable opponents/results, asymmetric pairings, colour conflicts.
- Semantic layer (`validateCanonical`, format independent): required fields,
  rating range, duplicate ids/start numbers, round range, byes with a black
  player, self-pairings, illegal result codes, repeat pairings.

Everything is reported as `{ code, severity, message, line?, field?, subject? }`
and aggregated into `ValidationReport` / `ImportReport` / `ExportReport` with
error and warning counts, entity counts and emitted-file sizes. Errors are
sorted before warnings and then by source line so a report reads like the file.

Existing validation was not weakened: pairing-engine validation
(`src/lib/pairing/dutch/validation.ts`) and round workflows are untouched.

### 4. Lossless round trips via the TRF extension namespace

Plain TRF cannot express internal UUIDs, board numbers, round lifecycle or
tie-break values. Gambit writes them as `XX*` extension lines (`XXP`, `XXB`,
`XXQ`, `XXT`, `XXV`, `XXM`), which other software ignores. A Gambit export
therefore re-imports without loss and re-exports byte-identically; a foreign
TRF still imports correctly, with synthetic ids (`trf-<start>`), dense board
numbering and rounds assumed scored.

### 5. Import is a validated staging step

`importTournamentDocument` parses, validates and reports. It deliberately does
not write to the database: persisting a foreign tournament would have to invent
organization ownership, enrollment and round state, which belongs to the
tournament creation workflow rather than to a file parser. Callers get the
canonical document plus its report and can then drive the normal creation
services.

## Consequences

- Federation submission (TRF), system-to-system exchange (JSON) and
  spreadsheet consumption (CSV) are all available from one code path.
- Providers are pure text transforms: no React, DOM, Supabase or engine
  imports, so they are unit-testable and reusable from server functions, CLI
  scripts and future REST adapters.
- CSV remains export-only; formula injection is still guarded by the shared
  RFC-4180 serializer.
- Known limitations: TRF has no field for pairing timestamps, so timestamps
  survive only through the `XXQ` extension; legacy descriptive result codes
  ("white_win") are normalized to the canonical enum on the way in.

## Files

Added:
- `src/lib/interoperability/common/{types,reports,canonical,registry}.ts`
- `src/lib/interoperability/trf/{spec,serialize,parse,index}.ts`
- `src/lib/interoperability/json/index.ts`
- `src/lib/interoperability/csv/index.ts`
- `src/lib/interoperability/index.ts`
- `src/services/interoperability/{interop.schema,interop.repo,interoperability.functions}.ts`
- `tests/interoperability/interoperability.test.ts`
- `docs/architecture/adr/0026-fide-interoperability.md`

Modified:
- `docs/architecture/adr/README.md` (index entry)

## Test coverage

30 tests: registry contract and capabilities, canonical construction and
validation, TRF column placement, bye/pending handling, Gambit round trip
(semantic and byte-identical), foreign TRF import, asymmetric pairing and
colour conflict detection, unknown result characters with line numbers, JSON
exact round trip and schema violations, CSV datasets, dataset subsets, formula
injection guard, and report ordering/counting.
