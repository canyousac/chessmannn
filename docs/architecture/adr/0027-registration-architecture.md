# ADR 0027: Registration Architecture (Phase 2)

- Status: Accepted
- Implemented: Phase 2.1 (schema), Phase 2.2 (domain engine)
- Date: 2026-08-03

## Context

Phase 2 introduces a Registration Form Builder: organizers define a dynamic
form per tournament, the public submits entries, and organizers review and
approve them into the roster. Later product phases add QR payments,
intake, WhatsApp messaging, notifications, check-in, pairing eligibility and
certificates. The registration layer must absorb all of that additively,
without touching the completed pairing, standings, results, playoff or
interoperability subsystems.

## Decision

### 1. Registration is an intake layer above `tournament_players`

`tournament_players` remains the single operational enrollment table and the
only thing the pairing engine reads (ADR-0002, ADR-0010). Approving a
registration resolves-or-creates a `players` row and inserts a
`tournament_players` row. The engine is unchanged; a tournament with no
registration form behaves exactly as it does today.

### 2. Dynamic fields, not dynamic tables

Form structure lives in `registration_form_fields` (one row per field, ordered,
typed, with a JSONB `config`). Submitted answers live in a single
`registrations.answers jsonb` payload keyed by `field_key`. No per-form tables,
no schema migration per form.

The six operational/dedupe fields (`full_name`, `email`, `phone`, `dob`,
`rating`, `federation`) are additionally **projected into typed columns** so
they can be indexed for duplicate detection and player upsert. `answers`
remains the complete source of truth for what the registrant typed.

### 3. Validation is compiled once, enforced on the server

A pure function turns field descriptors into a Zod schema. The client uses it
for inline UX; the server runs the same compiler before any write. Client
validation is never the gate.

### 4. Nothing aggregate is stored (ADR-0003)

Capacity counts, waiting-list positions and duplicate scores are derived on
read. There is no `waitlist_position` and no `registration_count` column, for
the same reason there are no stored standings: they would require invalidation
on every status change.

Capacity consumers are `pending + approved` (a pending submission holds a
provisional seat). Capacity is enforced inside a `SECURITY DEFINER` function at
write time so two concurrent submissions cannot oversell the last seat.

FIFO ordering for the waiting list comes from an immutable
`registrations.sequence` identity column; position is
`row_number() over (order by sequence)` computed on read.

### 5. Public access is write-mostly and definer-mediated (ADR-0014)

Registrations carry heavy PII, and RLS is row-level rather than column-level.
Therefore `anon` receives **no grant at all** on `registrations`. Anonymous
submission and status lookup go exclusively through narrow `SECURITY DEFINER`
functions — the same pattern already used by `public_tournament_players`.
`anon` may read only `published` form definitions, which contain no PII.

Each registration carries a unique `public_token` giving the registrant access
to exactly one row.

### 6. One transition function, extended lifecycle

All status changes flow through a single transition function so notifications
(a later phase) have exactly one place to hook. The `registration_status` enum
deliberately reserves `payment_pending` and `checked_in` now, so the QR
Payments and Check-in phases require no enum migration and no lifecycle
redesign — only new transitions becoming legal.

### 7. Generic audit trail

`registration_events` is an append-only, generically-typed lifecycle log
(`event_type text`, `payload jsonb`), mirroring `history_log`. Any future phase
(payment captured, message sent, checked in, certificate issued) records itself
here without a schema change.

### 8. `registration_number` reserved, not generated

`registrations.registration_number` exists as a nullable text column with a
per-scope unique index. Human-facing numbering (badges, certificates, payment
references) is a later phase; reserving the column now means numbering can be
backfilled without a migration on a live table.

### 9. Tournament-level first

`registration_forms` carries both `tournament_id` and `event_id` (at least one
required), so event-level shared registration is schema-ready. Implementation
of the event-level workflow is **deferred** until the tournament-level flow is
complete.

## Consequences

- Registration is fully additive: no existing table, column, policy, grant or
  constraint is modified. The pairing fingerprint is unaffected.
- Adding a field type is one entry in a field registry; adding a lifecycle
  event is one row in `registration_events`.
- Derived counts and positions cost a query rather than a stored column, and
  can never drift.
- Public submission depends on definer functions being correct, since RLS
  alone does not protect the PII columns. Those functions are the security
  boundary and are reviewed as such.

## Implementation notes

### Phase 2.1 — Foundations (schema)

`db/migrations/20260803000100_registration_forms.sql`,
`db/migrations/20260803000200_registrations.sql` and
`src/services/registration/registration.types.ts`. Additive only; reserved enum
values are in place so no later phase needs an enum migration.

### Phase 2.2 — Field model & validation engine

`src/lib/registration/` implements decisions 2, 3, 4 and 6 as pure TypeScript:
no React, no Supabase, no server functions, no mutable module state, and
deterministic output for identical input.

| Module | Responsibility |
|---|---|
| `fieldTypes.ts` | Descriptor / config / condition types, reserved system keys, reserved future field types, `RegistrationConfigError` |
| `fieldConfig.ts` | Config normalization and rejection of malformed configs; condition parsing and evaluation |
| `fieldRegistry.ts` | One entry per field type: default config, default value, validator builder, renderer metadata, editor metadata, capability flags |
| `validation.ts` | `buildRegistrationSchema(fields)` — the single validation source of truth |
| `status.ts` | The lifecycle state machine (decision 6) with per-transition reason codes |
| `duplicate-scoring.ts` | Weighted scorer over supplied candidates (decision 4) |
| `capacity.ts` | Constant-time `pending + approved` resolver (decision 4) |
| `waitlist.ts` | FIFO positions derived from `sequence` (decision 4) |

Refinements decided while implementing, all consistent with the decisions above:

- **Registry-driven, not switch-driven.** Adding a field type is one entry in
  `FIELD_REGISTRY`. `photo`, `signature` and `payment_screenshot` are *reserved*
  rather than registered, so a form referencing one is rejected instead of
  silently degrading to text.
- **Malformed config is an error, not a fallback.** Unknown config keys,
  non-regex patterns, incoherent bounds, empty or duplicated options and
  unresolvable condition targets all throw `RegistrationConfigError`. The same
  compiler runs on the server, so silent tolerance would be a security defect.
- **Conditional logic lives in config, not in code.** `visibleWhen` and
  `requiredWhen` accept a clause or an `all` / `any` group over 11 operators.
  Requirement is evaluated after visibility: an invisible field is never
  required. Invisible and hidden answers are stripped by default and can be
  rejected instead (`stripInvisible: false`) on the server path.
- **`section_header` collects no value.** `renderer.collectsValue` is the single
  flag distinguishing layout from data, so no caller special-cases it.
- **Duplicate scores saturate.** A conclusive signal (matching external ID, or
  email plus name) reaches score `1` without being diluted by unmatched soft
  signals. A `block` duplicate policy blocks only at `exact` confidence and
  otherwise warns, so a coincidental name clash cannot lock a registrant out.
- **Capacity and waitlist remain derivations.** Both take counts or rows as
  input and return decisions; neither reads or writes anything. Waiting-list
  positions come from `sequence` on every call, confirming decision 4.

Not implemented in Phase 2.2, deliberately: form builder UI, public registration
pages, organizer review pages, server CRUD, notifications and QR payments
intake. Phase 2.3 (Form Builder) consumes this engine and must not reimplement
validation, status, capacity or duplicate rules.

## Phase 2.3 addendum — Organizer Form Builder

- The builder is a **thin shell**: all field mutations are pure functions in
  `lib/registration/builder.ts`, and validity is whatever `normalizeFields` +
  `buildRegistrationSchema` say. React never decides validity, status, capacity
  or duplicates.
- **Publish is a server-side gate.** `publishRegistrationForm` re-normalizes and
  re-compiles on the server; a client that believes a form is valid can still be
  rejected. Client-side validation is an affordance, not the authority.
- **Explicit save only.** No autosave: an organizer's draft is never persisted
  behind their back. Unsaved edits are guarded by the router blocker and
  `beforeunload`.
- **Reserved types stay visible but unusable.** `photo`, `signature` and
  `payment_screenshot` appear in a Reserved palette group and cannot be added, so
  the roadmap is discoverable without allowing a form to reference an
  unimplemented type.
- **System fields are editable but undeletable**, preserving the reserved keys the
  Phase 2.1 schema depends on.
- **One renderer.** `RegistrationFormRenderer` drives both the builder preview and
  the future public form; a second renderer would let preview and reality drift.
- **Additive engine change only:** a `defaultValue` config key. No schema change,
  no migration, pairing fingerprint untouched.

## Phase 2.4 addendum — Public Registration

- **Token, not slug.** Public access is an unguessable `public_token`; a draft
  form is indistinguishable from a missing one, so form existence leaks nothing.
- **Definer-mediated writes only.** Anonymous callers reach `registrations`
  exclusively through `public_submit_registration`; the table keeps no `anon`
  grant, so submitted PII cannot be read back through the Data API. The
  duplicate probe is an existence oracle that returns no PII.
- **Status is a server decision.** It is resolved from live counts at write
  time; the capacity indicator the client renders is advisory. A client cannot
  request `approved`.
- **Duplicates warn, never reject** (decision 4). A flagged submission is stored
  with its report for organizer review.

## Phase 2.5 addendum — Organizer Inbox

- **One write path.** Every decision, single or bulk, runs through
  `organizer_review_registration`, so status change, enrollment, audit event and
  waiting-list promotion are one transaction and cannot drift apart. This is
  decision 6 realized in SQL.
- **The UI renders the machine's verdict.** `availableActions` delegates to
  `evaluateTransition`; React never enumerates transitions. Rejection requires a
  reason in the dialog *and* in SQL.
- **Reports are read, not recomputed.** The duplicate report shown in the review
  panel is the one the scorer wrote at detection time
  (`duplicateReportFromEvents`); the browser never re-scores, so what the
  organizer sees is what the system decided.
- **Removal is soft.** The audit trail stays append-only (decision 7).

## Phase 2.6 addendum — Hardening, Import and Duplicate Resolution (final)

This addendum closes ADR-0027. Phase 2 is implemented end to end and every
decision above is realized in the repository.

- **The resolution dialog owns no rules.** Which of approve anyway / reject
  duplicate / merge / keep both exist, and whether each is legal from the
  current status, comes from `duplicateResolutionOptions(status)` — which asks
  the Phase 2.2 status machine. An unavailable action is disabled and shows the
  machine's own reason, so the UI can never propose a move SQL would refuse.
  This keeps decision 6 single-sourced even in an interactive surface.
- **Plan twice, trust the server.** `planDuplicateResolution` gates the dialog's
  confirm button and runs again inside `resolveDuplicate` before the RPC. The
  client-side check is an affordance, exactly as publish is in Phase 2.3.
- **Merge is additive and reports conflicts.** `planMergeAnswers` lets the
  surviving registration keep every answer it already has and gain only what it
  is missing; differing values are returned as conflicts and surfaced to the
  organizer instead of being overwritten. Merging cancels the reviewed entry
  rather than deleting it, so the audit trail remains complete.
- **Keep both is a first-class outcome.** Dismissing the flag causes no status
  change, so a coincidental clash never forces an organizer's hand — the
  counterpart of "duplicates warn, never reject".
- **Import re-derives everything server-side.** `importRegistrations` re-parses
  and re-scores the CSV before writing; the preview the organizer approved is
  advisory. The upload is bounded (2 MB, 10,000 rows) by the request schema so a
  hostile file cannot exhaust the worker before the parser sees it.
- **Reads stay aggregate-free.** Import candidate lookup probes only the values
  the file contains, and reports and analytics come from one pre-aggregated SQL
  round trip. No path loads the registration table to count, confirming
  decision 4 at organizer scale.
- **Canonical documentation.** `docs/registration/REGISTRATION_MODULE.md` is the
  module reference; this ADR remains the record of *why*, not *what*.

Reserved and still unimplemented, by design: `payment_pending` and `checked_in`
statuses, the `photo` / `signature` / `payment_screenshot`
field types, `registration_number` generation, event-level shared registration
and notifications. Phase 3 (QR Payment) consumes the reserved payment status and
field type without an enum or registry migration.

**Status: Accepted — fully implemented (Phases 2.1 – 2.6).**

## Phase 2.6b implementation note — workflow integration

A completed capability that an organizer cannot find does not exist. Phase 2.6b
therefore added no rules, only navigation, and did so without duplicating any:

- **One state source.** `useTournamentRegistration` is the only place the
  tournament UI derives registration status, counts and enablement; the header
  menu, the Registration tab and Edit tournament are views over it. This keeps
  the status machine and capacity engine single-sourced.
- **One URL definition.** `lib/registration/public-link.ts` defines the
  `/register/:token` path; nothing else builds that string.
- **Deep links, not duplicated panels.** Reports open the existing inbox panel
  via `?panel=reports` rather than a second reports surface.

**Status: Accepted — fully implemented (Phases 2.1 – 2.6b). Phase 2 complete.**
