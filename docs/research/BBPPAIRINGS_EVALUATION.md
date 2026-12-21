# BBP Pairings Evaluation (Phase 16.0)

Research only. No production code, provider, schema, migration, UI or pairing
behaviour was changed by this phase. Every statement about *our* engine below is
grounded in the current implementation; anything not derivable from the code or
from published bbpPairings material is marked
"Unable to verify from implementation."

---

## 1. Project profile

| Attribute | Finding | Source |
| --- | --- | --- |
| Name | BBP Pairings (`BieremaBoyzProgramming/bbpPairings`) | GitHub |
| Purpose | Swiss pairing **engine** only (not a tournament manager) | README.txt |
| Language | C++20 (plus C, Makefile) | GitHub |
| Created | 2016-08-06 | GitHub |
| Stars / forks | ~107 / ~46 | GitHub |
| Open issues | ~10-12 | GitHub |
| Contributors | Effectively single-maintainer (`jbierema`, 89 commits; one drive-by contributor) | GitHub |
| Latest release | **v6.0.0**, 2026-02-01 — 2025 Dutch rules (effective 2026), initial TRF-2026 support | Release notes |
| Previous releases | v5.0.1 (2023-02), v5.0.0 (2022-01, GPL to Apache-2.0, C++14 to C++20, Clang support), v4.1.0, v4.0.0, v3.0.0, v2.2.0, v2.1.0 | Releases page |
| License | **Apache-2.0** since v5.0.0 (GitHub's detector reports "Other" because of the bundled `LICENSE.txt` layout) | Release notes v5.0.0 |
| Distribution | Source plus prebuilt binaries for `x86_64`/`i386` Linux and Windows. No macOS, no ARM, no WASM build published | Release assets |
| Adoption signal | v6.0.0 `x86_64-pc-linux` ~975 downloads; v5.0.1 Windows x86_64 ~638 | Release asset counters |

### Maturity and viability

- **Mature but low-velocity.** Roughly one release per year; a three-year gap
  between v5.0.1 (2023) and v6.0.0 (2026). The 2026 release tracks the FIDE 2025
  Dutch rules revision, which is strong evidence the project follows the
  handbook rather than drifting.
- **Bus factor 1.** One maintainer produces essentially all commits. This is the
  single largest long-term risk.
- **Interface is a de-facto standard.** The CLI mirrors the JaVaFo 1.4 advanced
  user manual (with the JaVaFo author's permission) and consumes FIDE TRF files,
  so it is replaceable by JaVaFo or a future engine with the same contract.
- **Named production users:** Unable to verify from implementation. Download
  counters and star count indicate real but modest adoption in the club tooling
  ecosystem; no vendor list is published.
- **Burstein system is explicitly flawed and not FIDE-endorsed** per the README.
  Only the **Dutch** system is relevant to us, and only that part should ever be
  considered for integration.

---

## 2. FIDE compliance comparison

Our side is `src/lib/pairing/dutch/*` behind `DutchSwissProvider`; findings are
carried over from `docs/audits/PAIRING_ENGINE_AUDIT.md` and re-checked against
the code.

| FIDE Dutch area | Our `DutchSwissProvider` | bbpPairings |
| --- | --- | --- |
| Rules edition | Ported from the `gambit-pairing` Python reference (ADR-0011); no edition declared in code | 2025 Dutch rules (effective 2026), declared in README |
| Score groups / BSN (Art. 1.2, 4.1) | Implemented (`score-groups.ts`, `types.ts`) | Implemented |
| Absolute criterion C1 (no rematch) | Implemented but **not guaranteed** — `repairRepeatPairings` is a heuristic and rematches were observed in 300-player simulations | Hard constraint of the matching model |
| C2 (absolute colour preference) | Implemented via `hasAbsoluteColorPreference` | Implemented |
| C3 (last-round topscorer rule) | Present in `history.ts` but **unreachable** — `totalRounds` is never passed by the provider, so it always evaluates to 0 | Implemented |
| Bye / PAB selection (Art. 1.6) | Implemented (`bye.ts`): active, not previously byed, then lowest score/rating/name | Implemented per current rules |
| Floaters / MDP handling (C.19, C.20) | Partially implemented: float mechanics exist (`recordDownfloat`, `floatHistory`), but `buildPairingCandidates()` in `src/services/round/pairing-history.ts` never populates `float_history`, so downfloat-history criteria are inert in production | Implemented |
| Colour history / balance (Art. 1.4, C.04-C.11) | Implemented as scored quality criteria; C.11 (three consecutive same colours) is treated as a **tiebreak, not a hard constraint** | Implemented per rule weighting |
| Transpositions / exchanges (Art. 6) | *Sampled* transpositions with a CPython MT19937 (`py-random.ts`); a `simplifiedPairings` path degrades quality above 50 players and, for odd fields >50, can drop a player (critical defect in the audit) | Exhaustive search over the bracket; no sampling cut-off |
| Acceleration (XXA) | **Missing** — no acceleration anywhere in `src/lib/pairing` | Supported via TRF XXA codes |
| Forfeits / half-point byes / adjourned games | **Missing** at engine level (results are raw facts, ADR-0003; the candidate DTO carries only `score`, `opponents`, `colors`, `has_received_bye`) | Supported through TRF fields; free points and adjustable adjourned-game values not yet supported in v6.0.0 |
| Determinism | Guaranteed and fixture-proven (`tests/pairing/dutch-swiss-parity.test.ts`) | Deterministic for a given TRF input; byte-parity with our engine is **not** expected |
| Certification | None claimed | Burstein explicitly not FIDE-endorsed; formal FIDE endorsement of the Dutch implementation: Unable to verify. |

**Summary.** bbpPairings is materially closer to the FIDE handbook on five
points: C1 hardness, C3 reachability, downfloat history, C.11 weighting and
acceleration. Our engine is better in exactly one respect that matters to this
product: it runs in-process, in TypeScript, with committed parity fixtures and
sub-5 ms latency at 1000 players.

---

## 3. Architecture fit

Current path:

```text
Tournament -> buildPairingCandidates() -> PairingProvider -> DutchSwissProvider -> ProposedPairing[]
```

Proposed path:

```text
Tournament -> buildPairingCandidates() -> BBPPairingsProvider -> TRF adapter -> engine -> output parse -> ProposedPairing[]
```

### Is the existing abstraction sufficient?

`PairingProvider.generate(request): PairingProposal` in
`src/lib/pairing/types.ts` is **synchronous and pure**. bbpPairings is a
process/WASM invocation: asynchronous and fallible. That is the single hard
mismatch.

Minimum architectural changes required (none of them made in this phase):

1. **Async provider result.** Widen the return type to
   `PairingProposal | Promise<PairingProposal>` and `await` at the call sites in
   `src/services/round/rounds.functions.ts`. Existing synchronous providers stay
   source-compatible.
2. **Richer `PairingCandidate`.** Actually populate the existing optional
   `float_history`, and add optional `results`, `forfeits`, `half_point_byes`
   and `acceleration` for TRF fidelity. Additive only.
3. **`PairingRequest` context.** Add optional `total_rounds` — required by TRF
   and already needed to make our own C3 rule reachable.
4. **Typed provider failure.** Introduce a `PairingEngineError` so a failed
   external engine surfaces as a server-function error rather than a corrupt
   proposal. Today a provider cannot fail.

No registry change is needed beyond adding a key; `getPairingProvider()` already
resolves by `tournaments.pairing_system`. The UI stays unaware of providers
(ADR-0010) and every proposal still passes the server-side validator (ADR-0002),
so authority does not move.

---

## 4. Integration strategy options

bbpPairings executes as a **native CLI binary**: it reads a TRF file, writes a
pairing file, and has no library API, no HTTP interface and no official
bindings.

| Option | How | Pros | Cons |
| --- | --- | --- | --- |
| **A. CLI on the app server** | `spawn('bbpPairings', ...)` from a server function | Simplest mentally; upstream binary unmodified | **Impossible on our runtime** — server functions run on a Worker runtime where `child_process` is a stub that throws, and there is no writable OS filesystem for TRF exchange |
| **B. WebAssembly build** | Compile the C++20 source with Emscripten and an in-memory FS shim; call it in-process | In-process, no new infrastructure, latency envelope unchanged, works on the current runtime if embedded at build time | We own the toolchain and repeat it per upstream release; C++20 + Emscripten is non-trivial; bundle size (native binaries are ~600 KB compressed, WASM likely larger); no upstream WASM target exists |
| **C. Sidecar HTTP service** | Container running the binary behind a small HTTP API | Upstream binary unmodified and trivially upgradable; isolates crashes and CPU; independently scalable | New deployable, new auth surface, new failure mode, added latency, ongoing cost; contradicts the current "Vercel + Supabase only" model |
| **D. Supabase Edge Function** | Deno function shelling out | Reuses existing project | Deno Deploy also forbids arbitrary native subprocesses; still needs a WASM build. Effectively option B with an extra hop |

Ranking for this project: **B > C > D > A**. Option A is disqualified by the
runtime, not by preference.

---

## 5. Deployment analysis

Current stack: TanStack Start on Vercel (Worker-style serverless runtime) plus
Supabase Postgres. Relevant constraints of the runtime the app already builds
against:

- No `child_process`; native subprocesses cannot be launched.
- No persistent writable filesystem; TRF exchange must be in-memory.
- All modules must be bundled at build time; there is no runtime resolution.
- Native ELF or `.node` artefacts cannot be loaded.

Conclusions:

- **Can bbpPairings run directly? No.**
- **Does it require a dedicated backend?** Only if we decline to build WASM.
- **Can it be containerized? Yes** — it is a static Linux binary.
- **Would it require serverless functions?** A WASM build runs inside the
  existing server functions; no new function type is needed.
- **Is a separate pairing service preferable?** Only as a fallback. It doubles
  the operational footprint of a product that currently has none beyond Vercel
  and Supabase, for an engine invoked a handful of times per tournament.

---

## 6. Adapter design (architecture only, no implementation)

```text
src/lib/pairing/bbp/
  bbp-provider.ts     PairingProvider impl; orchestration only
  trf-writer.ts       PairingRequest -> TRF-2026 text
  trf-reader.ts       engine output  -> ProposedPairing[]
  runtime.ts          engine invocation boundary (WASM module or HTTP client)
  errors.ts           PairingEngineError taxonomy
```

Responsibilities:

- **`bbp-provider.ts`** — implements `PairingProvider` with `id: "bbp_dutch"`,
  `systems: ["dutch_swiss"]`. Builds TRF, invokes the runtime, parses output,
  maps player numbers back to UUIDs, numbers boards, extracts the bye, stamps
  `provider_id`. Holds no engine knowledge.
- **`trf-writer.ts`** — pure `(PairingRequest) => { trf, numberToPlayerId }`.
  Deterministic player-number assignment (seed order, else rating then name).
  Pure and unit-testable with zero I/O, matching how `dutch/*` is tested today.
- **`trf-reader.ts`** — pure `(text, map) => ProposedPairing[]`. Rejects unknown
  player numbers, duplicate players and malformed lines.
- **`runtime.ts`** — the only impure module. Single `run(trf): Promise<string>`
  with a timeout budget and an engine-version string for provenance.
- **`errors.ts`** — `EngineUnavailable`, `EngineTimeout`, `EngineRejectedInput`,
  `EngineOutputInvalid`, `EngineProducedIllegalPairing`.

Error handling: any error aborts round generation and surfaces to the organizer.
**No silent fallback to `DutchSwissProvider`** — a hidden engine swap would make
a round non-reproducible and break the audit story.

Validation: unchanged and non-negotiable. Every proposal still runs through the
server-side validator per ADR-0002 before persistence; external provenance
grants no trust.

---

## 7. Data mapping

| Our `PairingCandidate` | TRF-2026 field | Notes |
| --- | --- | --- |
| `player_id` (uuid) | Starting rank number (001) | Requires a synthetic integer index plus reverse map; TRF has no UUID concept |
| `name` | 004 name | Truncated/padded to the fixed-width column |
| `rating` | 005 rating | Direct |
| `seed` | Starting-rank ordering | If null, derive from rating desc, then name |
| `score` | 011 points | Formatted to one decimal |
| `opponents[]` + `colors[]` | Per-round result triplets (opponent no., colour, result) | **Lossy today**: we store colour and opponent but not the result value, so win/loss/draw must be reconstructed from round-by-round score deltas or re-read from `player_round_state`. Highest-risk conversion. |
| `has_received_bye` | Round triplet `0000 - U` | Direct once the round index is known |
| `float_history[]` | Not transmitted | The engine recomputes floats from history, which removes our inert-field problem |
| `is_active` | Withdrawal marker (blank remaining rounds) | Direct |
| — (missing) | XXA acceleration | Not modelled by us at all |
| — (missing) | Forfeits, half-point byes, adjourned games | Not modelled by the candidate DTO |
| `PairingRequest.round_number` | XXR total rounds plus current round | Needs `total_rounds` added to the request |
| `allow_repeat_opponents` | No TRF equivalent | bbpPairings never permits rematches; a tournament configured to allow them cannot use this provider |

| bbpPairings output | Our `ProposedPairing` |
| --- | --- |
| Pair count header | Board count sanity check |
| `whiteNo blackNo` line | `white_player_id`, `black_player_id` via reverse map; `board_number` = line index + 1 |
| `playerNo 0` line | `is_bye: true`, `black_player_id: null`, `bye_player_id` |

**The result-value gap is the single blocking data problem.** TRF requires a
per-round result character; our candidate DTO carries none. Any real integration
must first widen `buildPairingCandidates()` to emit per-round results — a change
to production code and therefore out of scope here.

---

## 8. Migration strategy

Options considered:

1. **New tournaments only.** New Swiss tournaments default to the new engine;
   existing ones keep `DutchSwissProvider` forever.
2. **Per-tournament setting** (`Swiss Engine: Internal | BBP Pairings`), locked
   once round 1 is published.
3. **Global switch.** Rejected outright — it would change pairings mid-event.

**Recommended: option 2 with internal as the default.** An opt-in per-tournament
engine choice, immutable after the first published round, recorded on the
tournament so every round of an event is produced by one engine. Mid-tournament
switching must be impossible: FIDE pairing state is path-dependent, and mixing
engines within an event makes the result indefensible to an arbiter.

No existing tournament is ever re-paired or migrated. This needs a tournament
setting, i.e. a schema change — explicitly deferred to a later phase.

---

## 9. Testing strategy

Mirrors the existing fixture-parity approach (ADR-0011).

- **Differential harness.** Same candidate set into both providers; compare
  boards, colours and bye.
- **Sizes:** 10, 20, 50, 100, 300, 1000 players, each over a full event
  (`ceil(log2(n))` rounds), with even/odd fields, withdrawals, flat-rating
  fields and duplicate names.
- **Oracle:** bbpPairings is treated as the reference. Our engine is *not*
  expected to match board-for-board; sampling, `simplifiedPairings` and the
  MT19937 transposition order guarantee divergence.

Acceptance criteria for the new provider:

| Criterion | Threshold |
| --- | --- |
| Absolute FIDE violations (`severity: "error"` from `dutch/validation.ts`) | **0**, every round, every size |
| Players dropped or duplicated | **0** |
| Rematches | **0** unless the field makes it unavoidable, and then explicitly reported |
| Determinism | Identical output for identical input across 100 repeat runs and across processes |
| Latency | <= 250 ms p95 per round at 1000 players (versus < 5 ms today) |
| Existing suite | All current tests still pass, unchanged |

A useful by-product: running the harness *before* any integration turns
bbpPairings into an independent oracle for the defects already listed in the
pairing audit.

---

## 10. Performance

| Metric | Internal engine (measured in the pairing audit) | bbpPairings (estimated) |
| --- | --- | --- |
| Runtime, 100 players | < 1 ms | ~1-10 ms (WASM); plus 30-80 ms network for a sidecar |
| Runtime, 1000 players | < 5 ms | tens to a few hundred ms; exhaustive weighted matching is far more expensive than sampled search |
| Memory | Negligible, same JS heap | WASM: a few MB linear memory plus a 1-3 MB module in the bundle |
| Scalability | Effectively linear thanks to sampling and the 50-player simplification cut-off | Superlinear in bracket size; still within a request budget at realistic sizes |
| Cost | Zero marginal | WASM: zero marginal, larger cold start. Sidecar: a container running continuously for a few invocations per tournament — poor cost/benefit |

Pairing is invoked a handful of times per tournament, so even a 100x slowdown is
operationally irrelevant. **Performance is not an argument for or against
bbpPairings; correctness is.**

---

## 11. Risk assessment

| Risk | Severity | Notes |
| --- | --- | --- |
| Single-maintainer project (bus factor 1) | High | ~1 release/year, one 3-year gap. Mitigated by Apache-2.0 plus vendored source. |
| No official WASM target | High | We would own an Emscripten toolchain for a C++20 codebase and repeat it per upstream release. |
| Runtime incompatibility (no `child_process`, no native binaries) | High | Rules out the simple integration entirely. |
| Per-round results not modelled in our candidate DTO | High | TRF cannot be produced faithfully today; requires production changes. |
| Divergent pairings versus the current engine | Medium | Managed by locking the engine per tournament. |
| Sidecar operational burden | Medium | New deployable, auth surface, uptime dependency, cost — against the current zero-ops model. |
| Licensing | **Low** | Apache-2.0 since v5.0.0: commercial use, modification and distribution permitted with attribution and NOTICE. Compatible with a proprietary product. Vendoring must be from v5.0.0+ since earlier code was GPL. |
| Vendor lock-in | Low | The interface is TRF plus the JaVaFo CLI contract; JaVaFo is a drop-in alternative. |
| Rules drift | Low-Medium | v6.0.0 tracks the 2025 Dutch rules; our engine declares no rules edition at all, which is the larger drift risk. |
| Future extensibility | Positive | Acceleration, forfeits and half-point byes come with TRF — features we do not have and would otherwise build. |

---

## 12. Recommendation

**B — introduce bbpPairings as an optional provider — but not next.**

Evidence:

1. bbpPairings is more FIDE-conformant than our engine on C1 hardness, C3
   reachability, downfloat history, C.11 weighting and acceleration, and tracks
   the 2025 rules edition explicitly.
2. Apache-2.0 and a JaVaFo-compatible TRF interface make it low-lock-in and
   commercially safe.
3. The existing `PairingProvider` abstraction accommodates it with four small,
   additive changes — no redesign.
4. **But** three prerequisites are unmet: no WASM build exists, our candidate
   DTO cannot express TRF results, and the internal engine has known defects
   (dropped player above 50 in odd fields, unreachable C3, inert
   `float_history`, heuristic rematch repair) that are cheap to fix and would be
   masked, not resolved, by bolting on a second engine.

So: **do A first, then B.** Fix the audited defects in the internal provider —
it stays the default regardless — and in parallel use bbpPairings as an offline
differential oracle. Ship it as a selectable provider only once a maintained
WASM build and result-carrying candidates exist.

**C (replace) is rejected**: it makes a single-maintainer external dependency
load-bearing for the product's core function, discards the committed parity
corpus, and breaks reproducibility for every existing tournament.

---

## 13. Suggested Phase 16.1 scope

Ordered, each independently shippable:

1. **Fix the audited internal-engine defects** (see
   `docs/audits/PAIRING_ENGINE_AUDIT.md`): the >50-player odd-field dropped
   player, populate `float_history` in `buildPairingCandidates()`, pass
   `total_rounds` so C3 becomes reachable, promote C.11 to a hard constraint,
   and make rematch elimination exhaustive.
2. **Offline differential harness** under `tests/pairing/` (dev-only, opt-in via
   env) comparing our output against a locally built bbpPairings binary at
   10/20/50/100/300/1000 players. No runtime dependency shipped.
3. **Widen the candidate DTO** with per-round results, forfeits and half-point
   byes — additive, useful to our own engine independently of bbpPairings.
4. **WASM spike**: attempt an Emscripten build of bbpPairings v6.0.0, measure
   bundle size and latency, record the result. Go/no-go gate for 16.2.
5. **Defer** the `swiss_engine` tournament setting and `BBPPairingsProvider`
   itself until step 4 succeeds.
