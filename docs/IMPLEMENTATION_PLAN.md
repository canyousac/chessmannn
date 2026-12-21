# Implementation Plan — Historical Engineering Record

**This document is history, not status.** It records what each phase delivered,
which files and services it introduced, and which ADR governs it. Append a new
record when a phase completes; never rewrite an existing one.

For anything current, read these instead:

- [`PROJECT_STATUS.md`](./PROJECT_STATUS.md) — current engineering status,
  production systems, guarantees, health, active phase, next-session checklist.
  **This is the single engineering entry point.**
- Business Roadmap (maintained externally) — the canonical product roadmap.
- [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md) — current architecture,
  boundaries, runtime modules.
- [`DATABASE_DESIGN.md`](./DATABASE_DESIGN.md),
  [`PAIRING_ENGINE.md`](./PAIRING_ENGINE.md),
  [`validation/PAIRING_VALIDATION_REPORT.md`](./validation/PAIRING_VALIDATION_REPORT.md),
  [`architecture/adr/`](./architecture/adr/).

## Project Rules (approved, still in force)

1. Architectural decisions require an ADR under `docs/architecture/adr/`.
2. Every phase must end with a clean production build, clean TypeScript, clean ESLint, and be deployable to GitHub + Vercel.
3. Do not implement future phases early.
4. Every feature lives behind a clean service layer.
5. Prefer reusable components over page-specific implementations.
6. Every database change is delivered as a Supabase migration.
7. Every schema change updates `DATABASE_DESIGN.md`.
8. Every API/service change is recorded here.
9. Every significant design decision has an ADR.
10. Do not remove or rewrite working functionality unless explicitly instructed.
11. Every completed phase updates `PROJECT_STATUS.md`.

## Phase Ledger (historical)

Original roadmap phases 1–11, then 13 onwards. There is no Phase 12. Detailed
records follow below, in the order they were written.

| Phase | Scope | Outcome |
|---|---|---|
| 1 | Deployment verification | Done |
| 2 | Documentation: SYSTEM_ARCHITECTURE, DATABASE_DESIGN, PAIRING_ENGINE, IMPLEMENTATION_PLAN, ADRs 0001–0003 | Done |
| 3 | Supabase schema + RLS + migrations | Done |
| 4 | Authentication + `_authenticated` gate + org bootstrap | Done (email/password; OAuth deferred) |
| 5 | Player management (catalog CRUD, CSV, clubs) | Done |
| 6 | Tournament management (create/list/settings, tiebreak order, status machine) | Done |
| 7 | Round management / pairing persistence | Done |
| 8 | Dutch Swiss pairing engine (modular port + parity harness) | Done |
| 9 | Results entry (round lifecycle) | Done |
| 10 | Standings + tiebreaks + cross-table (derived) | Done |
| 11 | Public `/t/:slug`, Realtime, reports, exports | Done |
| 11.2 | Player lists & multi-source enrollment | Done |
| 13 | Events & multi-section tournaments | Done |
| 14 / 14.1 / 14.3 | Playoff engine, final results, automatic playoff requirement | Done |
| 15.0 | Organization identity & workspace navigation | Done |
| 16.0 | Swiss engine strategy & bbpPairings feasibility (research) | Done — deferred |
| 16.1 / 16.1.1 / 16.1.2 | Dutch Swiss hardening, validation, colour-criteria hardening | Done |
| 16.2 | Pairing engine performance | Done |
| 16.3 | FIDE tournament interoperability (TRF / JSON / CSV) | Done |

## Service Layer History

The records below list the services each phase introduced. For the *current*
service inventory, read the repository (`src/services/`) — it is the source of
truth — with `PROJECT_STATUS.md` as the map.


### Phase 7 (implemented — see below)
- `services/pairing/pairings.functions.ts`: `savePairings` (validate + persist proposal from client engine).

### Phase 8 (implemented — see below)
- `services/round/rounds.functions.ts`: `generate`, `publish`, `undo`.

### Phase 9 (implemented — see below)
- `services/result/results.functions.ts`: `recordResult`, `bulkRecordResults`,
  `clearResult`.
- `services/round/completion.functions.ts`: `completeRound`.

### Phase 10 (implemented — see below)
- `services/standings/standings.functions.ts`: `getStandings` (server fn) +
  pure `computeStandings` composing `compute-stats.ts` and the tie-break
  registry.
- `services/tiebreaks/`: one module per rule — `buchholz`, `median`,
  `sonneborn`, `cumulative`, `headToHead`, `simple` — re-exported via
  `index.ts`.
- `services/crosstable/crossTable.functions.ts`: `getCrossTable` (server
  fn) + pure `buildCrossTable`.
- UI: `components/standings/StandingsPanel.tsx`, `StandingsTable.tsx`,
  `CrossTableView.tsx`; added as a "Standings" tab on the tournament
  dashboard.
- Tests: `tests/standings/{standings,tiebreaks,crosstable}.test.ts`
  with 4-, 5- (odd, byes) and larger fixtures.
- ADR-0013 "Derived Standings & Tie-break Engine".

### Phase 11 — Public Tournament Experience, Live View, Reports & Export (done)
- `services/public/`: `public.types.ts`, `public.schema.ts`, pure
  `public.mappers.ts` (`buildPublicFacts`, `factsToStandingsInput`,
  round-visibility predicates), `publicTournament.functions.ts`
  (`getPublicTournamentSnapshot`, unauthenticated, anon-key client) and
  shared `public.queries.ts` query options.
- `db/migrations/20260729001200_public_tournament_players.sql`: additive
  `SECURITY DEFINER` function exposing non-PII player columns for public
  tournaments. No table, column, policy or constraint changed.
- `lib/export/`: pure `csv.ts`, `tournament-export.ts` (players, pairings,
  results, standings, cross table × CSV/JSON) and DOM-only `download.ts`.
- `lib/reports/tournament-reports.ts`: pure `ReportTable` builders rendered
  by `components/reports/ReportTableView.tsx`; print rules in `styles.css`.
- `lib/realtime/channel-plan.ts` + `hooks/useTournamentRealtime.ts`: one
  debounced channel per running tournament, with poll fallback.
- Routes: `/t/$slug` (layout + SEO), `/t/$slug/` (tabs), `/t/$slug/print`.
- Tests: `tests/public/{public-snapshot,export,reports,realtime,large-tournament}.test.ts`.
- ADR-0014 "Public Tournament Experience".

### Phase 11.2 — Player Lists & Multi-Source Enrollment (done)
- `db/migrations/20260729001300_player_lists.sql`: `player_lists` and
  `player_list_members` (composite PK, cascade delete), org-scoped RLS,
  explicit grants, `updated_at` trigger. No existing table changed.
- `services/player-lists/`: pure `enrollment-sources.ts` (merge, dedupe,
  `planEnrollment`, `diffMembership`, filtering, sorting, selection helpers,
  `duplicateName`), `playerLists.schema.ts`, `playerLists.types.ts`,
  `playerLists.functions.ts` (CRUD, duplicate, membership add/remove/replace)
  and `enrollmentSources.functions.ts` (`searchPlayersPage` — server-side
  paginated + filtered search, `listSourceTournaments`).
- UI: sidebar entry "Player Lists", `/player-lists` (overview: name,
  description, player count, created date; open/edit/duplicate/delete),
  `/player-lists/$id` (search, checkbox table, add/remove, select all
  visible, clear selection), reusable `components/player-lists/PlayerPicker`.
- Enrollment: split button "Enroll Players ▼" (player list / previous
  tournament / all players / import CSV) and a multi-source
  `EnrollmentDialog` reusing `PlayerPicker`; last used source is remembered.
  `bulkCreatePlayers` now returns inserted ids so CSV import can enroll
  directly.
- Tests: `tests/player-lists/enrollment-sources.test.ts`.
- ADR-0015 "Player Lists".

### Phase 12
Never existed. Numbering jumps from Phase 11.2 to Phase 13; the admin console
(roles, org members) was never implemented — see *Known Discrepancies* in
[`PROJECT_STATUS.md`](./PROJECT_STATUS.md).

## Definition of Done (applied to every phase above)

- Code merged; production build, TypeScript (`tsgo`), ESLint and tests green.
- New/changed services recorded in this document.
- New/changed schema recorded in `DATABASE_DESIGN.md`.
- ADR(s) added for architectural decisions.
- `PROJECT_STATUS.md` updated.
- Deployable to GitHub + Vercel.

For the current route inventory, service inventory, testing strategy and health
status, see [`PROJECT_STATUS.md`](./PROJECT_STATUS.md) and
[`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md) — they are not duplicated
here.


## Phase 5 — Player Management (complete)

- Auth shim (email/password only) via `src/routes/auth.tsx`; full Google/OAuth deferred to Phase 4b.
- Layout gate at `src/routes/_authenticated/route.tsx` (`ssr:false`, `beforeLoad` redirect to `/auth`).
- Service layer:
  - `src/services/organization/organizations.functions.ts` — `ensureOrganization()` (server fn, wraps `bootstrap_default_org` RPC) and `getCurrentOrganization(context)` returning organization metadata (`{ id, name, kind, role }`) so multi-org support later is a helper-only change.
  - `src/services/club/clubs.functions.ts` — `listClubs`, `createClub`, `updateClub`, `deleteClub`.
  - `src/services/player/players.functions.ts` — `listPlayers`, `getPlayer`, `createPlayer`, `updatePlayer`, `deletePlayer`, `bulkCreatePlayers`; Zod input via `players.schema.ts`.
- UI:
  - `/auth` (public), `/dashboard`, `/players`, `/clubs` under `_authenticated/`.
  - Reusable `PlayerFormDialog` covering generic/FIDE/CFC player types.
  - CSV import/export (`src/lib/csv/players-csv.ts`) with per-line error reporting.
- Client bearer attach via `src/integrations/supabase/auth-attacher.ts`, registered as `functionMiddleware` in `src/start.ts`.
- Every organizer server fn uses `.middleware([requireSupabaseAuth])`; RLS unchanged.

Next: Phase 6 — Tournament Management.

## Phase 6 — Tournament Management (complete)

- Service layer:
  - `src/services/tournament/tournaments.schema.ts` — Zod schemas, tiebreak catalog (`TIEBREAK_KEYS`, `TIEBREAK_LABELS`), `slugify`, `isValidStatusTransition` (ADR-0009).
  - `src/services/tournament/tournaments.functions.ts` — `listTournaments`, `getTournamentBySlug`, `createTournament`, `updateTournament`, `deleteTournament`. All server fns use `.middleware([requireSupabaseAuth])`, scope by `getCurrentOrganization`, and pin `owner_id = auth.uid()` (satisfies migration 0009 INSERT guard). Slugs auto-generated from name with a uniqueness probe.
  - `src/services/tournament/enrollment.functions.ts` — `listEnrollments`, `enrollPlayers` (bulk upsert), `unenrollPlayer`, `updateEnrollmentSeed`.
  - `src/services/tournament/settings.functions.ts` — thin re-export (`updateTournamentSettings`) preserving a stable settings surface.
- UI:
  - `/tournaments` list and `/tournaments/$slug` dashboard under `_authenticated/`.
  - Reusable components: `TournamentForm`, `TournamentTable`, `TournamentHeader`, `EnrollmentDialog`.
  - Dashboard tabs: Overview, Players, Settings, Rounds (empty state — Phase 8 will fill in).
- No pairings, rounds, results, or standings introduced this phase.

Next: Phase 7 — Swiss Pairing Engine.

## Phase 7 — Round Management (complete)

Round workflow with a placeholder pairing provider. No Swiss algorithm, no
standings, no tiebreaks.

- Pairing provider interface (`src/lib/pairing/`): `PairingProvider`,
  `PlaceholderProvider`, registry keyed by `tournaments.pairing_system`. The UI
  never learns which provider produced a pairing set. See ADR-0010.
- `src/services/round/rounds.schema.ts` — derived six-phase lifecycle
  (`pending → generated → editable → published → in_progress → completed`),
  transition predicates, and `validatePairingSet` invariants shared by client
  and server (ADR-0002).
- `src/services/round/rounds.mappers.ts` — `RoundDetail` / `PairingRow` DTOs.
- `src/services/round/rounds.functions.ts` — `listRounds`, `getRound`,
  `generateRound`, `savePairings`, `publishRound`, `unpublishRound`,
  `startRound`, `completeRound`, `deleteRound`, `recordResult`.
- UI: `RoundsPanel`, `PairingsTable`, `PairingEditorDialog`, `RoundPhaseBadge`,
  wired into the Rounds tab of `/tournaments/$slug`.
- Published rounds are locked; undo publish is refused once results exist.
- No schema changes: the lifecycle is derived from `rounds.status` +
  `rounds.published_at`.

Next: Phase 9 — Standings and tiebreaks.

## Phase 8 — Dutch Swiss pairing engine (complete)

`DutchSwissProvider` replaces the placeholder behind the unchanged
`PairingProvider` interface. No UI, service-API, or database changes.

- Engine ported module-by-module into `src/lib/pairing/dutch/` (see
  PAIRING_ENGINE.md for the module map). Each module is pure and unit-testable.
- Determinism: CPython-compatible MT19937 so randomised transposition sampling
  matches the reference exactly.
- Parity suite: `tests/pairing/dutch-swiss-parity.test.ts` runs 10 tournament
  cases / 51 rounds captured from the reference engine; every round must match
  the reference pairings and bye, and produce zero `error`-severity validation
  issues.
- Three reference defects were fixed on both sides (Limbo double-append, sticky
  MDP detection, dropped/rematched players) — see ADR-0011.
- Placeholder provider retained for tests and as a fallback.

## Phase 13 — Events & multi-section tournaments (complete)

An `events` layer groups tournaments into festival sections (ADR-0017). The
Pairing, Results, Standings, Public Tournament, Reports and Player List
surfaces are unchanged; `tournaments.event_id` is nullable so every existing
standalone tournament and `/t/{slug}` URL keeps working.

- Migration `20260729001500_events.sql` — `event_status` enum, `events` table
  with grants + RLS, and nullable `event_id` / `venue` / `start_date` /
  `end_date` on `tournaments`.
- `src/services/events/` — schema, types, pure helpers (inheritance,
  registration planning, cheap scoreboards) and server functions for CRUD,
  archive, duplicate, attach/detach, shared registration and lazy per-section
  statistics; plus the anon public snapshot.
- `src/lib/reports/event-reports.ts` — event summary report with CSV/JSON
  export, reusing the existing `ReportTable` model.
- UI: `Events` sidebar entry, `/events` list, `/events/$id` detail (Overview,
  Sections, Shared registration, Reports), public `/event/$slug`, and a
  "Create as standalone / event section" choice in the tournament form.
- Statistics load on demand, one request per section, so large festivals open
  instantly.

## Phase 14 — Playoff Engine (complete)

An optional playoff decides the champion when players finish level and the
tiebreaks should not settle it (ADR-0018). Fully additive: a tournament with no
playoff behaves exactly as before, and playoff results never enter Swiss
scores, tiebreaks or standings.

- Migration `20260729001600_playoffs.sql` — `playoff_type`, `playoff_status`,
  `playoff_purpose` and `playoff_match_result` enums plus `playoffs`,
  `playoff_players`, `playoff_rounds`, `playoff_matches` with grants, RLS via
  the existing `can_read_tournament` / `can_write_tournament` helpers, and
  `set_updated_at` triggers.
- `src/services/playoffs/` — schema (Zod), types, pure `bracket-builder`
  (standard seed order, byes for the top seeds, deterministic), pure
  `progress-playoff` (advance the winner into one downstream slot, draws are
  replayed), row mappers, persistence helpers and server functions:
  `getPlayoff`, `createPlayoff`, `recordPlayoffResult`, `clearPlayoffResult`,
  `resetPlayoff`, `updatePlayoff`, `deletePlayoff`, plus the anon
  `getPublicPlayoff`.
- `src/lib/reports/playoff-reports.ts` — bracket and champion-summary reports on
  the existing `ReportTable` model (Swiss leader, how the title was decided,
  playoff champion).
- UI: `Playoff` tab in the organizer tournament dashboard (create from the
  players tied for first or a manual 2–8 selection, record results, restart,
  delete) and a read-only bracket tab on the public `/t/{slug}` page, shown only
  when a playoff exists.
- Phase 14 implements single elimination; the other playoff types are reserved
  in the enum and rejected by the create schema until implemented.

## Phase 14.1 — Final Results Engine (complete)

Derived, presentation-only finishing order that reconciles the frozen
Swiss / Round Robin standings with a completed playoff (ADR-0019). No schema
change, no migration, nothing persisted.

- `src/services/final-results/` — `final-results.types.ts`,
  `final-results.helpers.ts` (pure `deriveFinalResults` / `getFinalResultsStatus`),
  `final-results.schema.ts`, `final-results.repo.ts` (read-only loaders) and
  `final-results.functions.ts` (`getFinalResults` server function).
- Ranking: champion rank 1, runner-up rank 2, then furthest playoff round
  reached; same-round eliminations keep standings order; non-qualifiers rank
  below all playoff participants in standings order.
- States: `standings_only` (no playoff), `pending` (playoff undecided — no
  partial placings shown), `final`.
- `src/lib/reports/final-results-reports.ts` — `final-results` and
  `final-results-summary` report tables.
- UI: `Final Results` tab in the organizer dashboard and on the public
  `/t/{slug}` page, a champion summary on the tournament overview, and a
  "standings are frozen" banner on the standings view.
- Pairing, results, standings, tiebreak and playoff engines unchanged.

## Phase 14.3 — Automatic Playoff Requirement Evaluation (complete)

The system, not the organizer, decides whether a configured playoff is actually
required once the tournament is completed (ADR-0020). No schema change, no
migration.

- Standings Engine now publishes ranking metadata on every row:
  `rank_group`, `rank_group_size`, `is_rank_resolved`. Players share a rank
  group only when every configured tiebreak leaves them level; rank clustering
  reuses the sort comparison so `direct_encounter` resolves ranks correctly.
- `src/services/playoffs/playoff-requirement.ts` — pure, deterministic
  `evaluatePlayoffRequirement()` returning `required`, `reason`,
  `qualifiedPlayers`, `unresolved_ranks`, `configuration`, `configurationValid`,
  `status` and `evaluated_at`. Champion / qualifier / placement rules; `custom` reserved.
  It consumes resolved standings only and never recomputes a tiebreak.
- `src/services/playoffs/playoff-requirement.repo.ts` — orchestration:
  loads status + standings + existing playoff, evaluates, and auto-creates a
  **draft** playoff with the qualified players locked when one is required, the
  configuration is valid, and none exists. Idempotent. `startDraftPlayoff` moves draft → running.
- `src/services/playoffs/playoff-requirement.functions.ts` —
  `evaluatePlayoffRequirementFn`, `startPlayoff`.
- `src/services/tournament/status.ts` — `isTournamentCompleted` covers the
  database `finished` status, so Final Results publish automatically when no
  playoff is required.
- Reports: `playoff-evaluation` (purpose, required, reason, qualified players,
  timestamp).
- UI: organizer Playoff tab shows the requirement verdict, the locked
  qualifiers and a "Start playoff" action; the public page shows
  "Playoff Pending" until the bracket finishes.
- Tests: `tests/playoffs/playoff-requirement.test.ts`,
  `tests/standings/rank-metadata.test.ts`.


## Phase 15.0 — Organization Identity & Workspace Navigation

Branding/navigation only; no tournament logic changed. See
[ADR-0021](./architecture/adr/0021-organization-identity-and-workspace-navigation.md).

- `src/services/organization/organization-identity.ts` — pure placeholder
  detection, name normalization/validation, avatar initials.
- `src/services/organization/organizations.functions.ts` — `CurrentOrganization`
  gains `needsOnboarding`; new `updateOrganizationName` server function
  (`requireSupabaseAuth`, RLS-scoped).
- `src/hooks/useOrganization.tsx` — organization context for the
  `_authenticated` subtree so renames rebrand the app instantly.
- `src/hooks/useWorkspaceSidebar.ts` — persisted collapsed state + width
  (200–400px, 72px collapsed rail, double-click reset).
- `src/hooks/useTheme.ts` — light/dark/system preference persisted locally.
- `src/components/layout/WorkspaceSidebar.tsx` — shared sidebar contents for the
  resizable desktop aside and the mobile/tablet drawer; Organization section on
  top, Profile/Settings pinned to the bottom.
- `src/components/organization/OrganizationOnboardingDialog.tsx` — first-login
  prompt for the academy/club name.
- Routes added: `/profile`, `/settings` (Sign Out lives in Settings → Account).
- Tests: `tests/organization/organization-identity.test.ts`.

## Phase 16.0 — Swiss Pairing Engine Strategy & BBPPairings Feasibility (complete)

Research only. No production code, provider registration, schema, migration, UI
or pairing behaviour was changed. See
[ADR-0022](./architecture/adr/0022-bbppairings-feasibility.md) and
[`docs/research/BBPPAIRINGS_EVALUATION.md`](./research/BBPPAIRINGS_EVALUATION.md).

- Project assessment of bbpPairings: Apache-2.0 since v5.0.0, C++20,
  single-maintainer, ~1 release/year, v6.0.0 (2026-02) implementing the 2025
  FIDE Dutch rules and initial TRF-2026 support.
- FIDE compliance comparison against `DutchSwissProvider`: bbpPairings is ahead
  on C1 hardness, C3 reachability, downfloat history, C.11 weighting and
  acceleration; our engine is ahead on in-process latency and committed parity
  fixtures.
- Architecture fit: the existing `PairingProvider` abstraction is sufficient
  with four additive changes (async return type, richer `PairingCandidate`,
  `total_rounds` on `PairingRequest`, typed `PairingEngineError`).
- Integration and deployment: bbpPairings is a native CLI; it cannot run on the
  current Worker-style serverless runtime. WebAssembly in-process is the
  preferred path, a sidecar container the fallback.
- Adapter design (`src/lib/pairing/bbp/`), full candidate-to-TRF data mapping,
  migration strategy (per-tournament engine, locked after round 1), parity
  testing plan at 10/20/50/100/300/1000 players, performance estimates and a
  risk register are documented in the evaluation.
- **Recommendation: B, deferred** — keep improving the internal Dutch provider
  (Phase 16.1) and treat bbpPairings as an offline differential oracle; ship it
  as an optional provider only after a maintained WASM build and
  result-carrying candidates exist.

## Phase 16.1.2 — FIDE Colour Criteria Hardening (complete)

Fixes the two class-D colour violations found by Phase 16.1.1 validation:
the absolute colour criterion now applies in every round (topscorer exemption
retained) and every fallback path is colour-aware, with unavoidable relaxations
reported in `PairingProposal.metadata.colour_relaxations`. Engine-internal and
backward compatible: no provider, workflow, schema or UI change. Nine ADR-0011
parity fixture rounds were regenerated because the reference output breached the
criterion. See [ADR-0024](./architecture/adr/0024-fide-colour-criteria-hardening.md)
and `docs/validation/PAIRING_VALIDATION_REPORT.md` §8.

## Phase 16.1 — FIDE Dutch Swiss Hardening (complete)

Eliminates the correctness defects found by the Phase 16.0 audit. The
`PairingProvider` interface, provider registration, database schema and UI are
unchanged; `DutchSwissProvider` remains the default Swiss engine. See
[ADR-0023](./architecture/adr/0023-dutch-swiss-hardening.md).

**P0 — correctness**

- Bye selection moved ahead of every pairing path, including the simplified
  large-field path, which previously dropped one player from every odd-field
  round above 50 active players.
- New `src/lib/pairing/dutch/repair.ts`: coverage, exhaustive rematch repair,
  one-round dead-end avoidance and C.11 enforcement, all deterministic.
- Unavoidable rematches are reported in
  `PairingProposal.metadata.forced_repeats` instead of passing silently.
- `validatePairingSet(pairings, eligible, { requireFullCoverage: true })` is
  enforced server-side in `generateRound` and `savePairings`.

**P1 — FIDE compliance**

- `PairingCandidate.float_history` is derived in
  `src/services/round/pairing-history.ts`, activating criteria C.19/C.20.
- `PairingRequest.total_rounds` is supplied by `rounds.functions.ts` and
  threaded through `brackets.ts` into `meetsAbsoluteCriteria`, activating the
  last-round criterion C3.
- FIDE C.11 (three identical colours running) is a hard constraint; relaxations
  are counted in `metadata.relaxed_color_constraints`.

**P2 — verification**

- `tests/pairing/dutch-swiss-hardening.test.ts`: coverage, byes, validator,
  rematch repair, float history, C3, C.11 and determinism at 51/100/101/300/301
  players plus 500/1000-player determinism runs.
- `scripts/pairing/differential-harness.ts` — dev-only TRF exporter and diff
  against a local `bbpPairings` binary (`BBP_BIN=... bunx vite-node
  scripts/pairing/differential-harness.ts -- --players 100 --rounds 9`).

**Service layer changes**

- `src/lib/pairing/types.ts`: `PairingRequest.total_rounds`,
  `PairingProposal.metadata` (both optional and additive).
- `src/services/round/rounds.schema.ts`: `PairingSetValidationOptions`.
- `src/services/round/pairing-history.ts`: derived float history.

## Phase 16.1.1 — Real-Tournament Validation (complete)

Validation only; no production code, schema, provider or UI changed. The
`DutchSwissProvider` was replayed round by round through the production path
across a corpus of realistic tournaments (field size, rating spread, round
count, withdrawals, late entries, prior byes) and audited against the FIDE
checklist. Two class-D colour-criterion defects were found and fixed by Phase
16.1.2. Tooling: `scripts/pairing/validation/{simulate,audit,tournaments}.ts`,
`scripts/pairing/validation-suite.ts`,
`tests/pairing/real-tournament-validation.test.ts`. Full report:
[`docs/validation/PAIRING_VALIDATION_REPORT.md`](./validation/PAIRING_VALIDATION_REPORT.md).

## Phase 16.2 — Pairing Engine Performance (complete)

Behaviour-preserving optimisation of the Swiss engine. No pairing rule, provider
interface, workflow, validation strictness, schema or UI change; no randomness,
parallelism or async introduced. Every step was gated on an unchanged pairing
fingerprint. See
[ADR-0025](./architecture/adr/0025-pairing-engine-performance.md).

- `scripts/pairing/fingerprint.ts` — behavioural fingerprint harness over the
  validation corpus, stress tiers and extra field sizes. Baseline digest
  `4eb7689dd0a491d1ade72a3c7a756f75`, unchanged by every step.
- Step 1 — per-player colour-fact cache in `lib/pairing/dutch/colors.ts`.
- Step 2 — allocation-free `havePlayed` lookups in `lib/pairing/dutch/types.ts`.
- Step 3 — hoisted loop invariants and forward-scanning cursors in
  `lib/pairing/dutch/{repair,brackets}.ts`.
- Step 4 — single-pass round-history sorting in
  `services/round/pairing-history.ts`.
- Result: corpus total 1154ms → 402ms (2.87x overall, 4.88x at 1000 players)
  with byte-identical output and the full regression suite green.

## Phase 16.3 — FIDE Tournament Interoperability (complete)

Tournament data exchange with FIDE-compatible software, entirely additive: the
pairing engine, workflows, standings, schema and routes are untouched. See
[ADR-0026](./architecture/adr/0026-fide-interoperability.md).

- `src/lib/interoperability/common/{types,reports,canonical,registry}.ts` — the
  `CanonicalTournament` document, the `TournamentFormatProvider` contract
  (`format` / `import` / `export` / `validate`), the layered issue/report model
  and the provider registry with format detection. `trfx`, `uscf`, `ecf` are
  reserved: adding a format means adding a provider file, not changing services.
- `src/lib/interoperability/trf/{spec,serialize,parse,index}.ts` — FIDE TRF
  fixed-column spec, exporter with `XX*` Gambit extensions for lossless
  round-trips, and a tolerant parser that also accepts foreign TRF files.
- `src/lib/interoperability/json/index.ts` — Zod-validated exact round-trip
  interchange format.
- `src/lib/interoperability/csv/index.ts` — export-only tabular provider
  (players, standings, cross-table, pairings, results, event summary) with a
  formula-injection guard.
- `src/services/interoperability/` — `interop.schema.ts` (Zod request shapes),
  `interop.repo.ts` (authorized snapshot loader) and
  `interoperability.functions.ts` (export / import / validate server functions).
- Import is a **validated staging step**: it produces a canonical document plus
  an import report and deliberately does not write to the database, because
  ownership and enrollment belong to the tournament creation workflow.
- Tests: `tests/interoperability/interoperability.test.ts` (30 tests — registry
  contract, TRF column alignment, lossless round-trips, foreign TRF import,
  CSV/JSON parity, report ordering).

## Phase 2.1 — Registration Foundations (complete)

Schema and decisions of record for the registration intake layer. Review-only:
no route, service or UI consumes it yet. See
[ADR-0027](./architecture/adr/0027-registration-architecture.md).

- `db/migrations/20260803000100_registration_forms.sql` — `registration_forms`
  and `registration_form_fields`, grants, RLS, and the additive nullable
  `tournaments.registration_form_id` column. `anon` may read published form
  definitions only.
- `db/migrations/20260803000200_registrations.sql` — `registrations` (typed
  dedupe columns plus an `answers jsonb` payload, immutable `sequence` identity,
  reserved nullable `registration_number`) and the append-only
  `registration_events` audit trail. `anon` receives no grant at all.
- `src/services/registration/registration.types.ts` — row and enum types plus
  `CAPACITY_CONSUMING_STATUSES`.
- Reserved for later phases without a future migration: `payment_pending` and
  `checked_in` statuses, `on_payment` approval mode, `file` and
  `section_header` field types.
- Tests: `tests/registration/foundations.test.ts` (9 tests — grants, RLS, anon
  exclusion, reserved enums, no stored aggregates, reversible down path).

## Phase 2.2 — Registration Field Model & Validation Engine (complete)

The pure domain engine every later registration feature consumes. No React, no
Supabase, no server functions, no schema change; the pairing fingerprint is
unchanged (`4eb7689dd0a491d1ade72a3c7a756f75`).

- `src/lib/registration/fieldTypes.ts` — field descriptor, config and condition
  types, reserved system field keys, reserved future field types and
  `RegistrationConfigError`.
- `src/lib/registration/fieldConfig.ts` — config normalization (unknown keys and
  incoherent bounds rejected), condition parsing, condition evaluation over 11
  operators plus `all` / `any` groups.
- `src/lib/registration/fieldRegistry.ts` — one entry per field type carrying
  default config, default value, validator builder, renderer metadata, editor
  metadata and analytics / searchable / dedupe capabilities; `normalizeFields`
  enforces unique keys, resolvable conditions and stable ordering. Adding a
  field type is one registry entry.
- `src/lib/registration/validation.ts` — `buildRegistrationSchema(fields)`
  compiles descriptors into a Zod schema and is the single validation source of
  truth for the builder, the public form, the server write path and future APIs.
  O(number of fields) to compile and to parse.
- `src/lib/registration/status.ts` — the pure lifecycle state machine over the
  Phase 2.1 statuses, returning allowed transitions, illegal targets and a
  reason code per transition. Reserved payment and check-in transitions are
  already declared.
- `src/lib/registration/duplicate-scoring.ts` — weighted scorer over supplied
  candidates only (external ID, email, phone, DOB, exact and fuzzy name, rating,
  club, federation) returning score, confidence, matched fields and reason, plus
  `applyDuplicatePolicy`.
- `src/lib/registration/capacity.ts` — constant-time resolver over
  `pending + approved` returning available seats, remaining capacity and an
  accept / waitlist / reject decision.
- `src/lib/registration/waitlist.ts` — FIFO resolver deriving positions from the
  immutable `sequence`, with the promotion frontier. Nothing is stored.
- Tests: `tests/registration/{field-registry,validation,status,duplicate-scoring,capacity}.test.ts`
  (82 new tests — registry contract, malformed configs, conditional visibility
  and requirement, every validation rule, transition legality and reachability,
  duplicate scoring and policy mapping, capacity edges, waitlist FIFO,
  immutability and determinism).
- Out of scope by design and not implemented: builder UI, public pages,
  organizer pages, server CRUD, notifications, QR.

## Phase 2.3 — Registration Form Builder (Organizer UI) (complete)

The organizer-facing builder at `/tournaments/$slug/registration`, built as a
thin shell over the Phase 2.2 engine. No validation, status, capacity, waitlist
or duplicate rule is reimplemented in React.

- `src/lib/registration/builder.ts` — pure builder operations: palette grouping
  (Basic, Choice, Chess, Layout, Upload, Reserved), key slugify + uniqueness,
  add / duplicate / delete / reorder / move, metadata and config patching, key
  rename with condition retargeting, descriptor round-trip, `validateBuilderForm`
  and `compileBuilderForm` (both delegate to `normalizeFields` and
  `buildRegistrationSchema`).
- `src/lib/registration/templates.ts` — Minimal, School Tournament, FIDE Rated
  Open as pure data.
- `src/lib/registration/fieldTypes.ts` / `fieldConfig.ts` — additive only: a
  `defaultValue` config key.
- `src/services/registration/registrationForms.{schema,functions}.ts` —
  authenticated server functions: load bundle, save draft, publish (server-side
  normalize + compile, rejecting invalid forms), close, reopen, list
  registrations.
- `src/components/registration/RegistrationFormRenderer.tsx` — registry-driven
  renderer shared by the preview and the future public form.
- `src/components/registration/RegistrationPreview.tsx` — live preview with
  engine-backed test validation.
- `src/components/registration/builder/{FormBuilder,FieldPalette,BuilderCanvas,FieldPropertiesPanel,RegistrationSettingsPanel,TemplatePicker}.tsx`
  — three-pane desktop layout collapsing to sheets on mobile, 44px targets,
  drag-and-drop plus keyboard reordering.
- `src/routes/_authenticated/tournaments_.$slug.registration.tsx` — tabs (Form
  Builder, Preview, Settings, Submissions, Waiting List), explicit Save draft /
  Publish / Close / Reopen, unsaved-change guards, per-route head metadata.
- Tests: `tests/registration/{builder,templates}.test.ts` (24 tests — palette
  contract, key rules, immutable mutations, system-field protection, engine
  error surfacing, descriptor round-trip, every template publishable).
- Out of scope by design: public registration pages, organizer review actions,
  notifications, QR payments.

## Phase 2.4 — Public Registration (complete)

The player-facing route `/register/$token`: a thin shell over the Phase 2.2
engine and the Phase 2.3 renderer. No validation, capacity or duplicate rule is
reimplemented.

- `db/migrations/20260803000300_public_registration.sql` — unguessable
  `public_token` plus overview metadata on `registration_forms`, and three
  `SECURITY DEFINER` functions: `public_registration_view` (published forms
  only), `public_registration_probe` (duplicate existence oracle returning no
  PII) and `public_submit_registration` (server-side status resolution,
  reference generation, rate limiting). `anon` keeps no grant on
  `registrations`.
- `src/lib/registration/submission.ts` — pure projection of answers into the
  reserved system columns.
- `src/lib/registration/rate-limit.ts` — per-worker sliding window in front of
  the authoritative SQL limit.
- `src/services/registration/publicRegistration.{schema,types,functions,queries}.ts`
  — anonymous read and write path; answers re-validated server-side, capacity
  and duplicates decided by `resolveCapacity` and `scoreDuplicates`.
- `src/routes/register.$token.tsx`, `src/components/registration/public/` —
  Tournament → Registration → Review → Confirmation, progress indicator, live
  engine validation, honeypot, mobile layout.
- Tests: `tests/registration/public-submission.test.ts`.
- Out of scope by design: organizer review, notifications, QR payments.

## Phase 2.5 — Registration Management (Organizer Inbox) (complete)

The organizer inbox at `/tournaments/$slug/registrations`. Inbox-shaped: tabs, a
searchable and filterable server-paginated list, bulk actions and a review
panel.

- `db/migrations/20260803000400_organizer_registration_inbox.sql` — paginated
  inbox query and counts, `organizer_review_registration` (the single
  transactional decision path: status change + enrollment + audit event +
  waiting-list promotion), soft delete and answer edits.
- `src/lib/registration/inbox.ts` — tabs, badges, attention sort,
  `availableActions` (delegating to the status machine), `canEditAnswers`,
  reference formatting, CSV export, `duplicateReportFromEvents` (reads the
  report stored at detection time; never re-scores).
- `src/services/registration/registrationInbox.{schema,functions}.ts` — list,
  detail (registration + fields + duplicate report + timeline), single and bulk
  review, soft delete, answer updates.
- `src/components/registration/inbox/{RegistrationInbox,InboxTable,InboxCards,InboxFilters,InboxBadges,CapacityPanel,BulkActionBar,RejectDialog,RegistrationDetailPanel,RegistrationTimeline,DuplicateReportCard}.tsx`
  — desktop table / mobile cards, right-rail review panel that becomes a bottom
  sheet, 44px targets.
- `src/routes/_authenticated/tournaments_.$slug.registrations.tsx` — the route
  shell with per-route head metadata.
- Tests: `tests/registration/inbox.test.ts`.
- Decisions of record: every decision flows through one SQL transaction; the UI
  offers only the transitions the status machine allows; rejection requires a
  reason in the dialog and again in SQL; inbox removal is a soft delete over an
  append-only audit trail.

## Phase 2.6 — Registration Hardening & Completion (complete)

The closing sub-phase of Phase 2: bulk intake, duplicate resolution, reporting,
and the performance and accessibility pass.

- `db/migrations/20260803000500_registration_hardening.sql` —
  `organizer_duplicate_candidates` (probes only the names, emails and phones an
  upload actually contains), `organizer_import_registrations` (one transaction,
  capacity respected), `organizer_registration_report` (pre-aggregated counts,
  sources, duplicate mix and trend) and `organizer_resolve_duplicate` (routes
  every resolution through the same review path as any other decision).
- `src/lib/registration/import-csv.ts` — delimiter and header detection, header
  mapping to field keys, per-cell coercion, engine validation, per-row status,
  `importRowSubject`, `applyExistingMatches`, `selectImportRows`.
- `src/lib/registration/duplicate-resolution.ts` — the resolution engine:
  `duplicateResolutionOptions(status)` asks the Phase 2.2 status machine which
  of approve anyway / reject duplicate / merge / keep both are legal;
  `planDuplicateResolution` validates a requested resolution (note for reject,
  target for merge) before anything is written; `planMergeAnswers` performs an
  additive merge reporting conflicts instead of overwriting;
  `duplicateMatchViews` presents the stored report.
- `src/lib/registration/{reports,analytics}.ts` — `buildRegistrationReport` and
  `buildRegistrationAnalytics` over the pre-aggregated snapshot. Nothing
  aggregate is stored.
- `src/services/registration/registrationHardening.{schema,functions}.ts` —
  `previewRegistrationImport`, `importRegistrations` (the CSV is re-parsed and
  re-scored server-side, so the approved preview cannot smuggle in a rejected
  row), `getRegistrationReport`, `resolveDuplicate` (re-runs
  `planDuplicateResolution` before the RPC). Upload bounded at 2 MB / 10,000
  rows by the schema.
- `src/components/registration/hardening/{RegistrationImportDialog,RegistrationReportsPanel}.tsx`
  — upload → preview → commit → downloadable per-row report; reports and
  analytics panel.
- `src/components/registration/inbox/DuplicateResolutionDialog.tsx` — the
  resolution dialog. Options, availability and unavailability reasons come from
  the engine; matched candidates come from the stored report; the confirm button
  is gated by `planDuplicateResolution`; merge shows which earlier registration
  is being merged into and reports filled fields and conflicts on success.
  `DuplicateReportCard` gained the entry point ("Resolve duplicate") in place of
  the Phase 2.5 "Merge later" placeholder.
- `docs/registration/REGISTRATION_MODULE.md` — the canonical Registration module
  document (layering, engine inventory, data, services, UI, guarantees,
  reserved surface).
- Tests: `tests/registration/{import-csv,hardening}.test.ts`. Suite total 737
  passing across 39 files.
- Out of scope by design: QR payments (Phase 3), notifications,
  event-level shared registration.

### Phase 2.6b — Registration workflow integration

Phase 2.6 shipped every registration capability but left several of them
reachable only by URL. This sub-phase made the module a first-class part of the
tournament workspace. Presentation only: no engine, schema, RLS or server
function behaviour changed.

- `src/hooks/useTournamentRegistration.ts` — one hook returning the tournament's
  form, status, version, public token, status counts, enabled state and a
  toggle. Header, dashboard tab and Edit tournament all read the same state.
- `src/components/tournaments/RegistrationMenu.tsx` — the header entry point:
  Form builder, Public registration page, Organizer inbox, Reports, Registration
  settings; surfaces form status and the pending count.
- `src/components/registration/RegistrationWorkflowPanel.tsx` — the Registration
  tab on `tournaments.$slug`, rendering Build → Publish → Share → Review with
  per-step state, counts and the enable/disable control.
- `src/components/registration/PublicRegistrationLink.tsx` +
  `src/lib/registration/public-link.ts` — the single definition of the
  `/register/:token` URL plus copy / open actions, reused by the tab and Edit
  tournament.
- `src/components/tournaments/TournamentForm.tsx` — Registration section:
  enabled, linked form and version, status, public URL, jump to builder.
- `src/routes/_authenticated/tournaments_.$slug.registrations.tsx` — accepts
  `?panel=reports` so the header's Reports item deep-links into the existing
  reports panel; added a "Back to tournament" affordance.
- `src/services/registration/registration.types.ts` /
  `registrationForms.functions.ts` — `public_token` added to the selected form
  columns so the link can be rendered without an extra round trip.

Verification: production build passing, TypeScript clean, ESLint 0 errors
(18 pre-existing warnings), 737 tests passing across 39 files.

## Phase 3.1 — QR Payment Foundation (complete)

The first Phase 3 sub-phase: the payment subsystem's architecture, its data
model, and manual QR (UPI) payment inside the existing public registration flow.
Registration was not redesigned — the flow gained a step, and its receipt now
surfaces the registration token the payment endpoints are keyed by. Manual
payments only: no gateway and no automatic verification. Decisions of record
are in [ADR-0028](./architecture/adr/0028-qr-payment-architecture.md); the module
document is [`payment/PAYMENT_ARCHITECTURE.md`](./payment/PAYMENT_ARCHITECTURE.md).

- `src/lib/payment/` — the pure engine: `types.ts` (provider ids, `PaymentStatus`,
  config shapes, `PaymentConfigError`), `providers.ts` (capability registry with
  `qr_upi` active and `bank_transfer` / `razorpay` / `stripe` / `cash` registered
  but unavailable), `status.ts` (the payment state machine, with Phase 3.2
  transitions declared and tagged `reserved`), `settings.ts` (organization and
  tournament settings validation, UPI normalisation, amount formatting),
  `requirement.ts` (`resolvePaymentRequirement`: not required / required but not
  ready / required and ready), `proof.ts` (screenshot type and size rules, UTR
  normalisation, storage path builder).
- `db/migrations/20260803000800_payment_foundation.sql` — `payment_provider`,
  `payment_status` and `payment_verification_mode` enums,
  `organization_payment_methods`, and the public `payment-qr` bucket.
- `db/migrations/20260803000900_tournament_payment_settings.sql` — per-tournament
  entry fee, currency, provider, verification mode and instructions.
- `db/migrations/20260803001000_registration_payments.sql` —
  `registration_payments` (one row per registration), the private
  `payment-proofs` bucket with `payment_proof_path_allowed`-gated policies, and
  the anonymous `SECURITY DEFINER` RPCs `public_payment_context` and
  `public_submit_payment_proof`. All three migrations are additive and carry
  `-- Down:` blocks.
- `src/services/payment/` — `payment.types.ts` (row mirrors and the non-PII public
  projections), `payment.schema.ts` (Zod input validation),
  `payment.repo.ts`, `organizationPayment.functions.ts` (auth-guarded organizer
  writes), `publicPayment.functions.ts` (anonymous context + proof submission,
  re-validating amount, provider capabilities and storage prefix server-side) and
  `publicPayment.queries.ts`.
- `src/components/registration/public/PaymentStep.tsx` — amount due, QR image with
  UPI fallback, reference, organizer instructions, screenshot picker with preview
  and engine-backed validation, optional UTR/notes, "I'll pay later".
- `src/components/registration/public/RegistrationProgress.tsx` — the step list is
  now supplied by the caller, so Payment appears only when a fee is due.
- `src/routes/register.$token.tsx` — the flow is Tournament → Registration →
  Review → Payment → Confirmation; the payment step is entered after a successful
  submission and skipped when nothing is owed.
- `src/components/registration/public/ConfirmationPanel.tsx` — payment summary
  when a payment was recorded.
- `src/services/registration/publicRegistration.{types,functions}.ts` —
  `receipt.registrationToken` exposes the token the RPC already returned.
- Tests: `tests/payment/engine.test.ts` (21 tests) — providers, status machine
  including unreachable Phase 3.2 transitions, all three requirement outcomes,
  settings validation, proof validation.
- Out of scope by design: payment gateways, organizer verification UI,
  refunds, invoices, `approval_mode = 'on_payment'` enforcement (Phase 3.2).

Verification: production build passing, TypeScript clean, ESLint 0 errors
(18 pre-existing warnings), 770 tests passing across 42 files.


## Phase 3.2 — Public QR Payment Experience (ADR-0028 §8)

Additive and backward-compatible. No schema change, no new RPC, no new provider:
the Phase 3.1 foundation (provider registry, payment state machine, requirement
resolution, proof validation, anonymous `SECURITY DEFINER` RPCs) is consumed
unchanged.

Added
- `src/lib/payment/public.ts` — pure helpers: `buildUpiDeepLink`,
  `copyableAmount`, `clampQrZoom` (+ `QR_MIN_ZOOM`/`QR_MAX_ZOOM`/`QR_ZOOM_STEP`),
  `describePaymentConfirmation`, `paymentAmountSummary`,
  `evaluateProofRateLimit` (sliding window, shared by browser and server) and
  `formatRetryAfter`.
- `src/components/payment/CopyButton.tsx` — accessible copy control with a polite
  live region and 44px touch target.
- `src/components/payment/PaymentQrPanel.tsx` — amount due with copy, QR with
  zoom controls and a full-screen dialog, download suppressed (no download
  affordance, drag and context menu prevented), UPI deep link on mobile,
  tournament / organization / UPI ID / account holder / reference rows with copy,
  organizer instructions.
- `src/components/payment/PaymentProofUploader.tsx` — choose, preview, replace and
  remove the screenshot; engine validation plus a decode check for corrupt files;
  optional UTR and notes.
- `tests/payment/publicExperience.test.ts` — 13 tests covering zoom clamping,
  copy payloads, deep link construction, confirmation copy, rate limiting and
  retry formatting.

Modified
- `src/components/registration/public/PaymentStep.tsx` — now composes the two new
  panels and owns the upload + client-side rate limit; unchanged contract with
  `register.$token.tsx`.
- `src/components/registration/public/ConfirmationPanel.tsx` — status copy from
  `describePaymentConfirmation` ("Pending verification"), plus the payment
  reference alongside the registration reference.
- `src/services/payment/publicPayment.functions.ts` — best-effort server-side
  rate limit on proof submission (`PAYMENT_RATE_LIMITED`) using the same pure
  limiter; all other validation unchanged.

Out of scope by design: organizer verification, gateways, notifications.

Verification: production build passing, TypeScript clean, ESLint 0 errors
(18 pre-existing warnings), full test suite passing.


## Phases 3.3 and 3.4 — OCR — removed (ADR-0033)

The OCR foundation (`src/lib/ocr/`) and extraction engine
(`src/lib/ocr/extractors/`), the automatic trigger on proof upload, the
organizer OCR panel and every `ocr_*` database object were removed from the
product. Payment screenshots are reviewed manually next to their submission
timestamp. Decision of record:
[ADR-0033](./architecture/adr/0033-remove-ocr-subsystem.md); removal migration
`db/migrations/20260810000000_remove_ocr_subsystem.sql`.

### Phase 3.5 — Organizer Payment Verification — Complete

Payment inbox, review panel with manual proof review and organizer-only notes,
approve / reject / request re-upload decisions, bulk actions, audit trail and
payment timeline. Reuses the Phase 3.1 payment state machine unchanged.

### Phase 3.6 — Payment Hardening & Completion — Complete

Closes Phase 3. Adds payment reports and analytics, and hardens the module for
real tournament scale.

**Reports and analytics.** One `security invoker` SQL aggregate,
`organizer_payment_report(_tournament_id, _days)`, returns status counts,
amounts per status, re-upload count, turnaround percentiles (`percentile_cont`) and a per-day trend. Pure engines in
`src/lib/payment/{reports,analytics}.ts` transform that aggregate into a
summary table, revenue report, turnaround report, gap-filled trend, six widgets
and per-section CSV. The engines never fetch
and never count rows, so they are fully unit-testable without Supabase.

**Scale.** The aggregate payload is fixed-size and independent of payment
volume, which is what makes 10,000 submissions cost what 10 cost. The
verification inbox pages server-side with a clamped page size. Indexes added
for the tab filter and the turnaround window.
`tests/payment/scale.test.ts` asserts the bound directly by driving the engines
with a 10,000-payment / 90-day aggregate and checking payload shape rather than
wall-clock timings.

**Security review.** No PII in the aggregate — counts, sums and dates only.
`security invoker` keeps existing organizer RLS as the only authorization rule;
no privileged client is used. Proof images remain private-bucket with per-view
signed URLs, never produced by the reporting path. `_days` is Zod-validated and
bound, never concatenated.

**Accessibility review.** Real `<table>` markup with `scope="col"` and
`sr-only` captions; the trend chart is decorative and always duplicated as a
table; controls meet the 44px target minimum.

**Deliberately not done.** Registration enrolment on payment approval. Folding
registration transitions into `organizer_decide_payment` would give the payment
module a competing authority over enrolment state, which ADR-0027 assigns to
the registration machine alone. Recorded in ADR-0030 §4.

New files: `db/migrations/20260803001200_payment_reporting.sql`,
`src/lib/payment/{reports,analytics}.ts`,
`src/services/payment/paymentReports.{schema,mapper,functions}.ts`,
`src/components/payment/reports/PaymentReportsPanel.tsx`,
`tests/payment/{reports,scale}.test.ts`,
`docs/architecture/adr/0030-payment-reporting-and-scale.md`.

Verification: production build passing, TypeScript clean, ESLint 0 errors
(19 pre-existing warnings), 908 tests passing across 48 files.

**Phase 3 — QR Payment — is complete.**

## Phase 4.1 — OCR Removal (complete)

Removed the OCR subsystem end to end: `src/lib/ocr/**`, `tests/ocr/**`,
`src/services/payment/paymentOcr.*`, the automatic trigger inside
`submitPublicPaymentProof`, `OcrPanel`, `ConfidenceBadge`, the inbox OCR column
and the payment-app / confidence filters, confidence bands and correction
merging in `src/lib/payment/{verification,reports,analytics}.ts`, and the
`ocr_*` columns, `payment_ocr_status` enum, `public_record_payment_ocr` RPC,
OCR indexes and `registration_source = 'ocr'` in the database. The screenshot
upload workflow is unchanged. `savePaymentReview` now writes organizer-only
`internal_notes`. Decision of record:
[ADR-0033](./architecture/adr/0033-remove-ocr-subsystem.md).

Verification: production build passing, TypeScript clean, ESLint 0 errors,
861 tests passing across 47 files.
