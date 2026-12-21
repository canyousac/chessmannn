# Project Status

| Field | Value |
|---|---|
| Version | 1.7 |
| Last Updated | 2026-08-10 |
| Current Product Phase | Phase 4 — Registration Confirmation & Payment Integration (COMPLETE: confirmation engine + organizer confirmation, payment configuration UI, public registration status page) |
| Current Engineering Milestone | Phase 4 closed and the OCR subsystem removed from the product (ADR-0033). Payment and confirmation capability is wired end to end; payment proofs are reviewed manually. |

**This document is the single engineering entry point.** It describes where the
project actually stands, verified against the repository — not what was planned.
Product direction lives in the Business Roadmap; implementation history lives in
[`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md).

## Project Health

Verified on 2026-08-04 against the current working tree.

| Check | Command | Status |
|---|---|---|
| Production build | `bun run build` | Passing |
| TypeScript | `bunx tsgo --noEmit` | Clean (0 errors) |
| ESLint | `bunx eslint .` | Clean (0 errors, 19 pre-existing `react-hooks/exhaustive-deps` and `react-refresh` warnings) |
| Tests | `bunx vitest run` | 931 passing / 50 files |
| Pairing corpus | `bunx vite-node scripts/pairing/validation-suite.ts` | Zero FIDE violations |
| Pairing fingerprint | `bunx vite-node scripts/pairing/fingerprint.ts` | Digest `4eb7689dd0a491d1ade72a3c7a756f75` |

---

# Project Overview

Gambit Pairing / Chess Manager (repository name: Blitzing) is a multi-tenant web
application for running Swiss-system and round-robin chess tournaments, from
registration through pairings, results, standings, playoffs and published final
results. It is a full port and re-architecture of the original PyQt6 desktop
application; the Python source remains a functional reference only.

**Vision.** One workspace where a club, academy or federation organizer runs an
entire event — single tournament or multi-section festival — with FIDE-correct
pairings, live public pages and exchangeable tournament files, without touching a
spreadsheet or a desktop install.

**Core philosophy: reduce organizer work, don't merely digitize it.**

- The system decides what can be decided: pairings, bye selection, colour
  allocation, tiebreak resolution, whether a playoff is actually required, and
  the final finishing order.
- Derived data is never stored. Standings, cross tables and final results are
  recomputed from raw facts, so there is nothing to reconcile or repair.
- The organizer confirms and overrides; they do not assemble.
- Determinism over cleverness: identical input always produces byte-identical
  pairings, which makes every behaviour regression-testable.

---

# Current Architecture

Production data and control flow:

```text
Organization            multi-tenant root, RLS boundary, branding
    ↓
Events                  optional festival layer grouping sections
    ↓
Tournaments             Swiss or round robin, own status machine
    ↓
Players                 org catalog + player lists → enrollments
    ↓
Rounds                  pending → paired → published → in_progress → completed
    ↓
Pairing Engine          PairingProvider (Dutch Swiss | Round Robin | placeholder)
    ↓
Results                 recorded facts, the only source of truth
    ↓
Standings               DERIVED on read (scores + tiebreak engine + cross table)
    ↓
Playoffs                optional, auto-evaluated requirement, single elimination
    ↓
Final Results           DERIVED on read (standings reconciled with playoff)
```

Key architectural properties:

- **`PairingProvider` abstraction** — every pairing system implements one
  interface (`src/lib/pairing/types.ts`). `DutchSwissProvider` is the default
  Swiss engine; round-robin and placeholder providers sit behind the same
  contract. The engine is pure TypeScript, module-per-concern, and never touches
  Supabase, React or the DOM (ADR-0010, ADR-0011).
- **Server owns pairings** — the client engine only *proposes*; server functions
  authorize, validate invariants (full coverage, no duplicates, no illegal
  rematches) and persist (ADR-0002).
- **Derived standings** — standings, tiebreaks and cross tables are never
  persisted; they are computed from players + rounds + results on every read
  (ADR-0003, ADR-0013).
- **Derived final results** — finishing order is computed from frozen standings
  plus playoff outcome; states are `standings_only`, `pending`, `final`
  (ADR-0019).
- **Service layer** — all data access lives in `src/services/<domain>/` as
  `createServerFn` RPC plus pure helpers. Components never query the database
  directly.
- **Multi-tenant** — organization-scoped RLS on every table, insert-ownership
  guards, UUID primary keys (ADR-0004, ADR-0005, ADR-0007).
- **Public / organizer separation** — organizer surfaces live under
  `src/routes/_authenticated/*`; public read-only surfaces (`/t/$slug`,
  `/t/$slug/print`, `/event/$slug`) run unauthenticated through anon-key clients
  and `SECURITY DEFINER` non-PII views, with Realtime updates (ADR-0014).

See [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md) and
[`DATABASE_DESIGN.md`](./DATABASE_DESIGN.md) for detail.

---

# Production Systems

Every entry below was verified to exist in the repository. Status legend:
**Production Ready** (shipped, tested, in use), **Beta** (shipped, narrower
coverage), **Experimental** (present but gated), **Future** (not in the
repository).

| Subsystem | Status | Where it lives | Notes |
|---|---|---|---|
| ✓ Organizations & multi-tenancy | Production Ready | `services/organization/`, migrations 000300/001000 | Bootstrap on first login, RLS scoping |
| ✓ Authentication | Production Ready | `routes/auth.tsx`, `integrations/supabase/*` | Email/password + `_authenticated` gate |
| ✓ Events (multi-section) | Production Ready | `services/events/`, migration 001500 | Nullable `event_id` keeps standalone tournaments intact (ADR-0017) |
| ✓ Player Management | Production Ready | `services/player/`, `services/club/`, `lib/csv/` | Catalog CRUD, clubs, CSV import/export, archive |
| ✓ Player Lists | Production Ready | `services/player-lists/`, migration 001300 | Reusable rosters + multi-source enrollment (ADR-0015) |
| ✓ Tournament Management | Production Ready | `services/tournament/` | Create/settings/status machine, tiebreak order (ADR-0009) |
| ✓ Dutch Swiss Engine | Production Ready | `lib/pairing/dutch/`, `dutch-swiss-provider.ts` | FIDE-validated, deterministic, hardened, optimized (ADR-0011/0023/0024/0025) |
| ✓ Round Robin Engine | Production Ready | `lib/pairing/round-robin/` | Berger tables, parity tested |
| ✓ Round Lifecycle | Production Ready | `services/round/` | Generate → edit → publish → start → complete → undo (ADR-0010) |
| ✓ Results Engine | Production Ready | `services/result/`, `services/round/completion.functions.ts` | Record/bulk/clear, publish locks (ADR-0012) |
| ✓ Standings Engine | Production Ready | `services/standings/` | Derived on read, rank-group metadata (ADR-0003/0013) |
| ✓ Tie-break Engine | Production Ready | `services/tiebreaks/` | Buchholz, median, Sonneborn-Berger, cumulative, head-to-head, simple |
| ✓ Cross Table | Production Ready | `services/crosstable/`, `components/standings/CrossTableView.tsx` | Derived |
| ✓ Playoff Engine | Production Ready | `services/playoffs/`, migration 001600 | Single elimination; other types reserved in enum (ADR-0018) |
| ✓ Playoff Requirement Evaluation | Production Ready | `services/playoffs/playoff-requirement*.ts` | System decides if a playoff is needed (ADR-0020) |
| ✓ Final Results | Production Ready | `services/final-results/` | Derived, never persisted (ADR-0019) |
| ✓ Public Tournament Pages | Production Ready | `routes/t.$slug*.tsx`, `services/public/` | Anon snapshot, Realtime, print view (ADR-0014) |
| ✓ Public Event Pages | Production Ready | `routes/event.$slug.tsx`, `services/events/publicEvent.functions.ts` | Festival scoreboard |
| ✓ Reports & Export | Production Ready | `lib/reports/`, `lib/export/` | Tournament/event/playoff/final-results tables, CSV + JSON |
| ✓ Organization Branding & Workspace | Production Ready | `components/layout/WorkspaceSidebar.tsx`, `components/organization/`, migration 001700 | Logo, rename, resizable sidebar, theme (ADR-0021) |
| ✓ TRF / JSON / CSV Interoperability | Production Ready (import = staging only) | `lib/interoperability/`, `services/interoperability/` | TRF import/export, JSON round-trip, CSV export, validation + reports (ADR-0026) |
| ◑ Playoff types beyond single elimination | Experimental | `services/playoffs/playoffs.schema.ts` | Enum values reserved, rejected by the create schema |
| ◑ TRFX / USCF / ECF formats | Experimental | `lib/interoperability/common/registry.ts` | Format reserved; add a provider file to enable |
| ○ Interoperability import → database write | Future | — | Import intentionally stops at a validated canonical document (ADR-0026) |
| ○ Admin console (roles, org members) | Future | — | Roles table exists (migration 000200); no UI |
| ○ Google / OAuth sign-in | Future | — | Email/password only today |
| ○ bbpPairings integration | Future (deferred) | `docs/research/BBPPAIRINGS_EVALUATION.md` | Recommendation B, deferred (ADR-0022) |
| ✓ Registration domain engine | Production Ready | `lib/registration/` | Field registry, validation compiler, status machine, duplicate scorer + resolution engine, capacity/waitlist, inbox, CSV import, reports, analytics (ADR-0027) |
| ✓ Registration Form Builder UI | Production Ready | `routes/_authenticated/tournaments_.$slug.registration.tsx`, `components/registration/builder/` | Palette, canvas with drag/keyboard reorder, properties panel, live preview, settings, templates, explicit save / publish / close (ADR-0027, Phase 2.3) |
| ✓ Public registration form | Production Ready | `routes/register.$token.tsx`, `components/registration/public/`, `services/registration/publicRegistration.functions.ts` | Token link, overview → form → review → confirmation, anonymous submit via SECURITY DEFINER RPCs (ADR-0027, Phase 2.4) |
| ✓ Registration management (organizer inbox) | Production Ready | `routes/_authenticated/tournaments_.$slug.registrations.tsx`, `components/registration/inbox/`, `services/registration/registrationInbox.functions.ts` | Tabs, filters, pagination, bulk decisions, review panel, timeline, capacity panel, one transactional review path (ADR-0027, Phase 2.5) |
| ✓ Registration hardening (import, duplicates, reports) | Production Ready | `components/registration/hardening/`, `components/registration/inbox/DuplicateResolutionDialog.tsx`, `services/registration/registrationHardening.functions.ts` | CSV import (server re-parsed), duplicate resolution dialog (approve / reject / merge / keep both), reports + analytics, accessibility and performance pass (ADR-0027, Phase 2.6) |
| ✓ Registration workflow integration | Production Ready | `components/tournaments/RegistrationMenu.tsx`, `components/registration/RegistrationWorkflowPanel.tsx`, `components/registration/PublicRegistrationLink.tsx`, `hooks/useTournamentRegistration.ts` | Registration menu in the tournament header, Registration tab on the tournament dashboard, registration section in Edit tournament, copy/open public link; no registration surface needs a hand-typed URL (ADR-0027, Phase 2.6) |
| ✓ QR Payment foundation + public payment experience | Production Ready | `lib/payment/`, `services/payment/`, `components/registration/public/PaymentStep.tsx`, `components/payment/`, migrations `000800`–`001000` | Provider registry (`qr_upi` active), organization payment methods, per-tournament entry fee, payment step after Review, manual screenshot + optional UTR/notes, private proof bucket, anonymous `SECURITY DEFINER` RPCs (ADR-0028, Phase 3.1) |
| ✓ Organizer payment verification | Production Ready | `components/payment/verification/`, `services/payment/paymentVerification.functions.ts` | Inbox, review panel, verify/reject decisions, `payment_pending` gating, `approval_mode = 'on_payment'` authoritative (ADR-0030, Phase 3.5) |

---

# Production Guarantees

**Dutch Swiss Engine** (`src/lib/pairing/dutch/`)

- ✓ Deterministic — identical input yields byte-identical pairings; fingerprint
  digest `4eb7689dd0a491d1ade72a3c7a756f75` is asserted by
  `scripts/pairing/fingerprint.ts`.
- ✓ FIDE validated — absolute and relative criteria audited across the
  validation corpus; see
  [`validation/PAIRING_VALIDATION_REPORT.md`](./validation/PAIRING_VALIDATION_REPORT.md).
- ✓ Zero duplicate players per round (validator enforced server-side).
- ✓ Zero dropped players — full-coverage validation on `generateRound` and
  `savePairings`.
- ✓ Zero illegal rematches — exhaustive rematch repair; unavoidable repeats are
  surfaced in `metadata.forced_repeats` rather than passing silently.
- ✓ Zero colour violations — absolute colour criterion applies in every round
  (topscorer exemption retained); relaxations reported in
  `metadata.colour_relaxations`.
- ✓ C.11 (three identical colours running) enforced as a hard constraint.
- ✓ Regression protected — parity fixtures, hardening suite, real-tournament
  validation suite, determinism runs at 500 and 1000 players.
- ✓ Performance optimized — corpus 1154ms → 402ms (2.87x; 4.88x at 1000
  players) with byte-identical output (ADR-0025).
- ✓ No randomness beyond the deterministic CPython-compatible MT19937 used for
  reference parity. No parallelism, no async in the engine.

**Round Robin Engine** — deterministic Berger tables, parity tested.

**Derived systems — never persisted:**

- Standings
- Tie-breaks
- Cross table
- Final results
- Playoff requirement verdicts

They are recomputed from players, rounds and recorded results on every read.
There is no cached ranking to invalidate, migrate or repair (ADR-0003).

**Data guarantees** — RLS on every table, explicit grants, insert-ownership
guards, UUID primary keys, additive migrations only.

---

# Technology Stack

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript, TanStack Router + Query, Tailwind v4, shadcn/ui |
| Framework | TanStack Start v1 (SSR + `createServerFn` RPC + server routes) |
| Backend | TanStack Start server functions in `src/services/<domain>/`; no edge functions |
| Database | Supabase Postgres — UUID PKs, RLS everywhere, SQL migrations in `db/migrations/` |
| Auth | Supabase Auth (email/password), `_authenticated` route gate |
| Realtime | Supabase Realtime, one debounced channel per running tournament, poll fallback |
| Storage | Supabase Storage (organization logos) |
| Build tools | Vite 7, Bun, `tsgo` typecheck, ESLint + Prettier |
| Testing | Vitest (unit, parity, validation, regression), Playwright available for E2E |
| Deployment | GitHub → Vercel (`vercel.json`); Supabase managed, env-configured |

---

# Product Roadmap

**The Business Roadmap is the canonical product roadmap.** This document does
not restate it and must never contradict it. Product priority questions are
answered by the Business Roadmap; engineering status questions are answered here.

- **Current — Phase 2: Registration Form Builder.** Organizer-defined
  registration forms feeding enrollment. Complete in the repository through
  Phase 2.6 (builder, public form, organizer inbox, hardening).
- **Current — Phase 3: QR Payment.** Payment collection tied to registration.
  Phase 3.1 (foundation: provider architecture, payment settings, payment step,
  manual proof submission) and Phase 3.2 (public QR payment experience: QR zoom
  and full-screen preview, copy UPI ID / amount / reference, proof preview,
  replace and validation, rate-limited submission, confirmation) are complete in
  the repository.
  Phases 3.3 and 3.4 (OCR foundation and extraction engine) were removed from
  the product; payment proofs are reviewed manually (ADR-0033).
  Phase 3.5 (organizer payment verification: inbox, review panel, decisions,
  bulk actions, audit trail) is complete in the repository.
  Phase 3.6 (payment reports and analytics, scale hardening to 10k
  submissions, security and accessibility review, canonical documentation) is
  complete in the repository. **Phase 3 is closed.**
- **Phase 4 — Registration Confirmation & Payment Integration — is complete.**
  The confirmation engine and organizer confirmation shipped earlier; ADR-0032
  closes the integration gaps: organizer payment configuration UI
  (`components/payment/settings/`) and the public `/status/$token` registration
  status page. The confirmed view now uses a responsive pass-and-bento layout,
  QR/download/print/share actions, event calendar and venue links, while continuing
  to render the existing server-authoritative status payload. Pending, rejected,
  invalid-token and payment-resume states remain on their existing flows.
- **Note.** ADR-0031 was never written; the Phase 4 decisions of record live in
  ADR-0030 and ADR-0032.
- **Future.** Continue exactly according to the Business Roadmap.

Note: the Business Roadmap is maintained outside this repository. It is not
currently checked in — see *Known Discrepancies*.

---

# Current Active Phase

**Engineering:** Phase 2.6 — Registration Hardening & Completion — is complete,
which closes Phase 2. The organizer can import registrations from CSV, resolve
every flagged duplicate, and read reports and analytics, all through the same
pure engine and the same transactional SQL write path the inbox uses.

Phase 2.6 also closed the discoverability gap: Registration is now reachable
from the tournament header menu, a Registration tab on the tournament dashboard
(Build → Publish → Share → Review), and a Registration section in Edit
tournament. Every Phase 2 feature — builder, public form, inbox, reports,
import, duplicate resolution, settings and the public link — is navigable from
the tournament UI; none requires a direct URL.

- `db/migrations/20260803000500_registration_hardening.sql` —
  `organizer_duplicate_candidates`, `organizer_import_registrations`,
  `organizer_registration_report` and `organizer_resolve_duplicate`. Reads are
  pre-aggregated in SQL; no path loads the registration table to count.
- `src/lib/registration/{import-csv,duplicate-resolution,reports,analytics}.ts`
  — CSV parse/map/coerce/validate, the resolution engine (legal actions per
  status, `planDuplicateResolution`, additive `planMergeAnswers`,
  `duplicateMatchViews`), and the report/analytics derivations.
- `src/services/registration/registrationHardening.{schema,functions}.ts` —
  `previewRegistrationImport`, `importRegistrations` (the CSV is re-parsed and
  re-scored server-side before any write), `getRegistrationReport` and
  `resolveDuplicate`.
- `src/components/registration/hardening/{RegistrationImportDialog,RegistrationReportsPanel}.tsx`
  and `src/components/registration/inbox/DuplicateResolutionDialog.tsx` — upload
  → preview → commit → per-row report, reports and analytics, and the duplicate
  resolution dialog offering approve anyway / reject / merge / keep both with
  availability taken straight from the status machine.
- `docs/registration/REGISTRATION_MODULE.md` — the canonical module document.
- Tests: `tests/registration/{import-csv,hardening}.test.ts`; 737 passing
  across 39 files.

Phase 2.5 Registration Management, Phase 2.4 Public Registration, Phase 2.3
Registration Form Builder, Phase 2.2 Registration Field Model & Validation
Engine, Phase 2.1 Registration Foundations and Phase 16.3 FIDE Interoperability
remain complete and green.

**Phase 3.1 — QR Payment Foundation — is complete.** The payment engine
(`src/lib/payment/`), service layer (`src/services/payment/`), additive
migrations `20260803000800`–`20260803001000` and the public payment step are in
the repository, documented in `docs/payment/PAYMENT_ARCHITECTURE.md` and
ADR-0028. Payments are manual: no gateway and no automatic verification.

**Phase 3.2 — Public QR Payment Experience — is complete.** The public payment
page consumes the Phase 3.1 foundation unchanged: `src/lib/payment/public.ts`
adds pure helpers (UPI deep link, copy payloads, QR zoom clamp, confirmation copy
and a sliding-window proof rate limit) and the experience is composed from
`src/components/payment/{CopyButton,PaymentQrPanel,PaymentProofUploader}.tsx`.
Download of the QR is deliberately disabled, proof uploads are validated in the
browser (type, size, decodability) and again server-side by the engine, and the
confirmation reports *Pending verification* with both the registration and
payment references.

**Phases 3.3 and 3.4 — OCR — removed.** The OCR foundation and extraction
engine were deleted from the product in ADR-0033. Payment screenshots are read
by an organizer alongside the submission timestamp; there is no extraction
engine, no confidence banding and no OCR data in the database.

**Phase 3.5 — Organizer Payment Verification — is complete.** It consumes the
reserved `verify`/`reject`/`resubmit` payment transitions; no enum or registry
migration was needed. The reserved `payment_pending` registration status and
`registration_forms.approval_mode = 'on_payment'` remain reserved and unused:
Phase 3.6 deliberately kept enrolment out of the payment module (ADR-0030 §4).

**Phase 3.6 — Payment Hardening & Completion — is complete.** Reports and
analytics run off one `security invoker` SQL aggregate
(`organizer_payment_report`) whose payload size is independent of payment
volume, so a 10,000-submission tournament costs what a 10-submission one costs.
The inbox pages server-side with a clamped page size. See ADR-0030.

**Phase 3.1 decisions of record**

- Payment status is a fact about money; registration status remains the sole
  authority on enrollment. Phase 3.1 records the payment only.
- `resolvePaymentRequirement` answers *not required* / *required but not ready* /
  *required and ready*; a paid tournament with an incomplete organizer
  configuration never behaves like a free one.
- The payment step runs *after* a successful submission, so a payment failure can
  never lose a registration, and it disappears from the flow when no fee is due.
- Proof screenshots live in a private bucket under
  `<organization_id>/<registration_public_token>/`, gated by a `SECURITY
  DEFINER` path helper; the amount is always re-resolved server-side.

**Phase 2.6 decisions of record**

- The duplicate resolution dialog offers exactly what
  `duplicateResolutionOptions(status)` says is legal; an action the status
  machine refuses is disabled with the machine's own reason, so the UI can never
  propose a move SQL would reject.
- `planDuplicateResolution` runs twice — once to gate the dialog's confirm
  button, once on the server before the write. The client's verdict is advisory.
- Merge is additive: the surviving registration keeps every answer it already
  has, gains only what it is missing, and conflicts are reported rather than
  overwritten.
- Keep both dismisses the flag without a status change, so a coincidental clash
  never forces a decision.
- An imported CSV is re-parsed and re-scored on the server; the preview the
  organizer approved cannot smuggle in a row the engine rejected.
- Reports and analytics come from one pre-aggregated SQL round trip; nothing
  aggregate is stored (ADR-0003).

**Phase 2.5 decisions of record**

- Every decision — single or bulk, approve, reject, waitlist, cancel — goes
  through the single `organizer_review_registration` transaction, so status
  change, enrollment, audit event and waiting-list promotion cannot drift apart.
- The inbox offers only the transitions `availableActions` returns; rejection
  requires a reason in the dialog and again in SQL.
- Removal from the inbox is a soft delete; the audit trail is append-only.

**Phase 2.4 decisions of record**

- Public access is token-based, not slug-based: the link is unguessable, and
  draft forms are indistinguishable from missing ones.
- Anonymous writes go exclusively through `SECURITY DEFINER` functions; the
  `registrations` table keeps no `anon` grants, so submitted PII can never be
  read back through the Data API.
- Status is resolved server-side from live counts at write time. A client
  cannot request `approved`, and the capacity check the UI shows is advisory
  only.
- Duplicates warn, never reject: a flagged submission is still stored with its
  report for organizer review in Phase 2.5.


**Phase 2.3 decisions of record**

- Explicit save only; no autosave. Navigating away with unsaved edits warns via
  the router blocker and `beforeunload`.
- Publish is a server-side gate: fields are normalized and the Zod schema is
  compiled on the server, so a form the client believes is valid can still be
  rejected.
- Reserved field types (`photo`, `signature`, `payment_screenshot`) are listed in
  the palette but cannot be added, keeping the roadmap visible without letting a
  form reference an unimplemented type.
- System fields can be edited but never deleted.
- Templates are pure data with no side effects; applying one replaces the draft
  fields only.

**Phase 2.2 decisions of record**

- One registry entry per field type carries default config, default value,
  validator builder, renderer metadata, editor metadata and the
  analytics / searchable / dedupe capability flags. Adding a field type is one
  registry entry; nothing else switches on field type.
- `photo`, `signature` and `payment_screenshot` are reserved: a form referencing
  one is rejected rather than silently rendered as text.
- `buildRegistrationSchema(fields)` is the single validation source of truth for
  the builder preview, the public form, the server write path and future APIs.
- Malformed field configuration throws `RegistrationConfigError` instead of
  degrading, because the same compiler runs on the server.
- Answers for invisible/hidden fields are stripped by default and can be
  rejected instead (`stripInvisible: false`) on the server path.
- The status machine is the only place a transition is judged legal; every
  transition carries a reason code for the audit trail and notifications.
- Duplicate scoring is pure over supplied candidates and never queries the
  database; a `block` policy only blocks on exact confidence.
- Capacity is constant-time over `pending + approved`; waiting-list positions
  are derived from `sequence` and never stored.

**Product:** Business Roadmap Phase 2 — Registration Form Builder — is in
progress.

**Phase 2.1 decisions of record (ADR-0027)**

- Registration is an intake layer above `tournament_players`; approval enrolls.
- Capacity consumers are `pending + approved`; positions and counts are derived
  on read (no `waitlist_position`, no `registration_count`).
- `registration_status` reserves `payment_pending` and `checked_in`, and
  so QR Payments and Check-in need no enum migration.
- `registrations.registration_number` is reserved and nullable; nothing
  generates it yet.
- `registration_events` is a generic append-only lifecycle audit trail.
- `anon` has no grant on `registrations` (PII); anonymous access will go through
  narrow `SECURITY DEFINER` functions.
- Event-level shared registration is schema-ready but deferred until the
  tournament-level workflow is complete.


**Objectives for the next phase (Phase 3 — QR Payment)**

- Payment collection tied to an existing registration, using the reserved
  `payment_pending` status and the reserved `payment_screenshot` field type.
- No change to the registration engine's validation, status, capacity,
  duplicate or waitlist rules; no change to pairing, results or standings.

**Dependencies (all already production ready)**

- Organizations + RLS scoping, Events layer, Player catalog + player lists,
  enrollment service (`services/tournament/enrollment.functions.ts`), public
  unauthenticated route pattern (`services/public/`).

**Exit criteria (applies to every phase)**

- Production build passes; TypeScript clean; ESLint clean; all tests passing.
- New regression tests for the new subsystem.
- New ADR for every architectural decision.
- `DATABASE_DESIGN.md` updated in the same change as any migration.
- `IMPLEMENTATION_PLAN.md` gains a historical record entry.
- `PROJECT_STATUS.md` updated (see *Maintenance Rules*).
- Deployable to GitHub + Vercel.

---

# Repository Standards

1. Repository documentation is authoritative for engineering; the Business
   Roadmap is authoritative for product direction.
2. Where documentation and implementation disagree, **the implementation is the
   source of truth** and the discrepancy is recorded, not silently "fixed".
3. Prefer additive changes. Never redesign completed architecture.
4. No schema changes unless genuinely required; migrations are additive and
   ordered (ADR-0006).
5. Do not modify `PairingProvider`, pairing rules, or validation strictness
   without an explicit approved phase.
6. No randomness, parallelism, concurrency or async in the pairing engine —
   deterministic behaviour is a guarantee, not a preference.
7. Every architecture decision requires an ADR; accepted ADRs are superseded,
   never rewritten.
8. Every feature requires regression tests. Every engine change must reproduce
   the pairing fingerprint digest.
9. Every feature lives behind the service layer; components never query the
   database directly.
10. Build, TypeScript, ESLint and tests must remain green at the end of every
    phase.

---

# Documentation Map

| Document | Responsibility |
|---|---|
| [`PROJECT_STATUS.md`](./PROJECT_STATUS.md) | **Current engineering status** — health, production systems, guarantees, active phase, next-session entry point |
| Business Roadmap (external) | **Product roadmap** — what to build and in what order |
| [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) | **Historical engineering record** — what each completed phase delivered, with ADR references |
| [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md) | Architecture, trust boundaries, runtime modules |
| [`DATABASE_DESIGN.md`](./DATABASE_DESIGN.md) | Entities, indexes, RLS, grants, migration discipline |
| [`ER_DIAGRAM.md`](./ER_DIAGRAM.md) | Entity relationships |
| [`PAIRING_ENGINE.md`](./PAIRING_ENGINE.md) | Swiss engine module map, invariants, tiebreaks, parity tests |
| [`validation/PAIRING_VALIDATION_REPORT.md`](./validation/PAIRING_VALIDATION_REPORT.md) | Engine validation — corpus, FIDE checklist, performance, readiness |
| [`audits/PAIRING_ENGINE_AUDIT.md`](./audits/PAIRING_ENGINE_AUDIT.md) | Engine audit findings that drove Phase 16.1 |
| [`research/BBPPAIRINGS_EVALUATION.md`](./research/BBPPAIRINGS_EVALUATION.md) | External engine feasibility study |
| [`registration/REGISTRATION_MODULE.md`](./registration/REGISTRATION_MODULE.md) | Canonical Registration module reference — layering, engine, data, services, UI, guarantees |
| [`architecture/adr/`](./architecture/adr/) | Architecture decisions 0001–0027, numbered and append-only |

---

# Next Session Checklist

Every future session performs these steps **before writing any code**:

1. Read `docs/PROJECT_STATUS.md` (this document).
2. Read the Business Roadmap — it decides what to build next.
3. Read `docs/IMPLEMENTATION_PLAN.md` for what already shipped and how.
4. Read `docs/SYSTEM_ARCHITECTURE.md` (plus `DATABASE_DESIGN.md` if data is
   involved, `PAIRING_ENGINE.md` if pairings are involved).
5. Read the ADRs relevant to the area being touched.
6. Summarize the understanding back to the user.
7. Identify the current active phase and confirm it against the repository.
8. Present an implementation plan (scope, files, tests, ADR, exit criteria).
9. **Wait for approval before changing code.**

---

# Known Discrepancies

Documentation vs repository, as of 2026-08-03. Implementation is the source of
truth; these are recorded rather than "corrected" in code.

| Discrepancy | Reality |
|---|---|
| Business Roadmap is referenced as canonical but is not checked into the repository | It is maintained externally; a future change should add `docs/BUSINESS_ROADMAP.md` or a link |
| `IMPLEMENTATION_PLAN.md` Phase 15.0 lists a `/profile` route | No `src/routes/_authenticated/profile.tsx` exists; profile/sign-out live in `/settings` |
| `IMPLEMENTATION_PLAN.md` originally described phases 2–6 and 12 as "planned" with a service inventory | Phases 2–11 shipped; a Phase 12 admin console does not exist. The planned inventory has been replaced by historical records |
| `docs/README.md` states "code follows the docs" | Superseded for status questions: this document treats the implementation as the source of truth |
| Old roadmap numbering (phases 1–11) vs later phases 13–16.3 | There is no Phase 12; numbering is historical, not sequential |
| Interoperability "import" | Parses and validates into a canonical document; it deliberately does not write to the database (ADR-0026) |
| ESLint | 0 errors but 18 pre-existing warnings (`react-hooks/exhaustive-deps` in organizer route components, `react-refresh/only-export-components` in shared component modules) |

---

# Maintenance Rules

`docs/PROJECT_STATUS.md` **must be updated in the same change** whenever:

- a phase completes;
- a major subsystem is added, promoted (Beta → Production Ready) or removed;
- the architecture changes;
- roadmap priority changes in the Business Roadmap;
- production guarantees change (including the pairing fingerprint digest);
- project health changes (build, TypeScript, ESLint, tests);
- a documentation/implementation discrepancy is found or resolved.

Update the Version and Last Updated fields at the top with every change. Keep
this document a status report: no implementation narrative (that belongs in
`IMPLEMENTATION_PLAN.md`), no product prioritization (that belongs in the
Business Roadmap).

# Phase 3.5 — Organizer Payment Verification — Complete

Organizer payment workspace at Tournament → Registration → Payments
(`/tournaments/$slug/payments`): four-tab inbox with server-side search, filters,
sorting and pagination; review panel with proof viewer (zoom / rotate / fit),
organizer-only internal notes, approve / reject / request-re-upload decisions through the
existing payment state machine, bulk actions limited to legal selections, audit
trail and payment timeline mirrored into the registration timeline.

Engine: `src/lib/payment/verification.ts`. Services:
`src/services/payment/paymentVerification.{schema,functions}.ts`. UI:
`src/components/payment/verification/`. Migration:
`db/migrations/20260803001100_payment_verification.sql`. Tests:
`tests/payment/verification.test.ts` (31).

# Phase 3.6 — Payment Hardening & Completion — Complete

Payment reports and analytics at Tournament → Registration → Payments →
Reports & analytics: status summary with collected value and share, revenue
report with collection rate against the configured entry fee, approval
turnaround (average / median / fastest / slowest), per-day trend with gap
filling, six analytics widgets and per-section CSV export.

**Scale.** Every number comes from one `security invoker` SQL aggregate,
`organizer_payment_report`, whose payload is fixed-size: four status counts,
four confidence buckets, four turnaround percentiles and one row per day in
the window. Payment volume does not change the payload shape, so 10,000
submissions cost what 10 cost. Turnaround percentiles are computed with
`percentile_cont` in Postgres, not by sorting in the browser. The verification
inbox pages server-side with `.range()` and a clamped page size; there is no
"load all" path. Indexes added: `(tournament_id, status)`,
`(tournament_id, verified_at)`.

**Security.** The aggregate carries counts, sums and dates only — no names,
emails, phone numbers, proof URLs or transaction references. It is
`security invoker`, so existing organizer RLS on `registration_payments` is
the only authorization rule and no privileged client is involved. Proof images
stay in a private bucket behind short-lived signed URLs generated per view;
the reporting path never mints one. The `_days` input is Zod-validated and
passed as a bound parameter.

**Accessibility.** Every report table is a real `<table>` with `scope="col"`
headers and an `sr-only` caption. The trend bar chart is `aria-hidden` and is
always paired with the same data as a table, so nothing exists only visually.
Controls meet the 44px minimum target height.

**Registration enrolment was deliberately not changed.** Approving a payment
records a fact about money; the registration machine (ADR-0027) remains the
sole authority on enrolment. Gated enrolment belongs to a registration-phase
ADR, not to the payment module. See ADR-0030 §4.

Engines: `src/lib/payment/{reports,analytics}.ts`. Services:
`src/services/payment/paymentReports.{schema,mapper,functions}.ts`. UI:
`src/components/payment/reports/PaymentReportsPanel.tsx`, tabbed into
`src/routes/_authenticated/tournaments_.$slug.payments.tsx`. Migration:
`db/migrations/20260803001200_payment_reporting.sql`. ADR:
`docs/architecture/adr/0030-payment-reporting-and-scale.md`. Tests:
`tests/payment/reports.test.ts` (33) and `tests/payment/scale.test.ts` (11).
Full suite: 931 tests passing / 50 files.

**Phase 4 — Registration Confirmation & Payment Integration — is complete.** Next product phase per the Business
Roadmap.
