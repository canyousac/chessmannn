# 22. bbpPairings feasibility: keep the internal Dutch engine, plan an optional provider

Date: 2026-07-31

Status: Accepted

## Context

Phase 16.0 was a research-only feasibility study (no production code, provider,
schema, migration, UI or pairing behaviour changed). The question: should
[bbpPairings](https://github.com/BieremaBoyzProgramming/bbpPairings) become an
additional Swiss provider alongside `DutchSwissProvider` (ADR-0010, ADR-0011)?

Findings are recorded in full in
[`docs/research/BBPPAIRINGS_EVALUATION.md`](../../research/BBPPAIRINGS_EVALUATION.md).
Summary of the material facts:

- bbpPairings is an Apache-2.0 (since v5.0.0), C++20, single-maintainer engine.
  Latest release v6.0.0 (2026-02) implements the 2025 FIDE Dutch rules and
  initial TRF-2026 support. Roughly one release per year, with a three-year gap
  before v6.0.0.
- It is a **native CLI binary** consuming TRF files. There is no library API, no
  HTTP interface, no official bindings and no published WebAssembly build.
- Our server functions run on a Worker-style serverless runtime: no
  `child_process`, no native binaries, no persistent filesystem, build-time
  bundling only. A native CLI therefore cannot run in-process.
- bbpPairings is more FIDE-conformant than our engine on five points: C1 as a
  hard constraint, reachable C3, downfloat history, C.11 weighting, and
  acceleration.
- Our `PairingCandidate` DTO carries no per-round result value, so a faithful
  TRF file cannot be produced from current data.
- `PairingProvider.generate()` is synchronous and infallible; an external engine
  is asynchronous and fallible.

## Decision

1. **Recommendation B, deferred: bbpPairings may become an optional additional
   provider, but not in the next phase.** `DutchSwissProvider` remains the
   default Swiss engine and is not replaced.
2. **Fix the internal engine first.** The defects recorded in
   `docs/audits/PAIRING_ENGINE_AUDIT.md` are addressed in Phase 16.1; a second
   engine would mask them, not resolve them.
3. **Use bbpPairings as an offline differential oracle** before considering it
   as a runtime dependency. Dev-only harness, no shipped dependency.
4. **The provider abstraction stays.** Integration, if it happens, requires only
   four additive changes: an async-capable provider return type, richer
   `PairingCandidate` fields (per-round results, populated `float_history`,
   acceleration), `total_rounds` on `PairingRequest`, and a typed
   `PairingEngineError`. No registry, route, service-signature or UI change.
5. **Execution model, if integrated: WebAssembly, in-process.** A sidecar
   container is the fallback only. A native CLI on the app server is
   impossible on the current runtime.
6. **Per-tournament engine selection, locked after round 1 is published.** No
   global switch, no mid-tournament switching, no re-pairing of existing
   tournaments. This requires a schema change and is deferred.
7. **No silent fallback.** If an external engine fails, round generation fails
   visibly. Every proposal continues to pass the server-side validator
   (ADR-0002) regardless of provider provenance.

## Consequences

- No code, schema or behaviour changed in Phase 16.0.
- The product keeps its zero-extra-infrastructure deployment (Vercel plus
  Supabase); adopting bbpPairings without a WASM build would end that.
- Adopting bbpPairings accepts a bus-factor-1 upstream dependency; Apache-2.0
  plus vendoring, and the TRF/JaVaFo-compatible interface (JaVaFo is a drop-in
  alternative), bound that risk.
- Acceleration, forfeits and half-point byes remain unimplemented in our engine;
  they arrive either through Phase 16.1 DTO work or with a TRF-based provider.
- Phase 16.2 is gated on a successful Emscripten build of bbpPairings v6.0.0.
