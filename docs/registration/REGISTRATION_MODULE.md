# Registration Module

| Field | Value |
|---|---|
| Version | 1.0 |
| Last Updated | 2026-08-03 |
| Status | Production Ready (Phase 2.1 – 2.6 complete) |
| ADR | [ADR-0027 — Registration Architecture](../architecture/adr/0027-registration-architecture.md) |

This is the canonical documentation of the Registration module: what it is, how
it is layered, every file that composes it, the data it owns and the guarantees
it makes. It describes the repository as it stands, not a plan.

---

## 1. Purpose

Registration is the **intake layer above `tournament_players`**. A registration
is an application to play; approval is what enrolls a player. Nothing downstream
(pairings, results, standings, playoffs, final results) changed to accommodate
it — approval calls the existing enrollment path.

Three audiences:

- **Organizer (builder)** — defines the form per tournament.
- **Player (public)** — submits through an unguessable token link.
- **Organizer (inbox)** — reviews, decides, imports, resolves duplicates and
  reads reports.

---

## 2. Layering

```text
  routes / components            React shells — no domain rules
        ↓
  services/registration/*        createServerFn RPC: authz, shape validation, IO
        ↓
  SQL functions (SECURITY DEFINER)  the only writers; transactional
        ↓
  lib/registration/*             pure engine — no React, no Supabase, no IO
```

Rule of the module: **every rule lives in `src/lib/registration/`**. React and
SQL consume it; neither reimplements it. Anything the UI can decide, the server
re-decides with the same pure function before writing.

---

## 3. Pure engine (`src/lib/registration/`)

| File | Responsibility |
|---|---|
| `fieldTypes.ts` | Field descriptors, config/condition types, reserved system keys, reserved future types, `RegistrationConfigError` |
| `fieldConfig.ts` | Config normalization (malformed config throws), condition parsing/evaluation over 11 operators plus `all`/`any` |
| `fieldRegistry.ts` | One entry per field type: default config, default value, validator builder, renderer + editor metadata, capability flags; `normalizeFields` |
| `validation.ts` | `buildRegistrationSchema(fields)` — the single validation source of truth (builder, public form, server write path) |
| `status.ts` | Lifecycle state machine; `evaluateTransition` is the only judge of transition legality, with a reason code per transition |
| `duplicate-scoring.ts` | Weighted scorer over supplied candidates (external ID, email, phone, DOB, exact/fuzzy name, rating, club, federation) + `applyDuplicatePolicy` |
| `capacity.ts` | Constant-time resolver over `pending + approved`: accept / waitlist / reject |
| `waitlist.ts` | FIFO positions derived from immutable `sequence`; nothing stored |
| `builder.ts` | Pure builder operations: palette grouping, key rules, add/duplicate/delete/reorder/move, patching, key rename with condition retargeting, `validateBuilderForm`, `compileBuilderForm` |
| `templates.ts` | Minimal, School Tournament, FIDE Rated Open, Paid Open (entry fee) — pure data; the paid template sets `approvalMode: 'on_payment'` and carries an advisory payment hint only |
| `submission.ts` | Projection of answers into the reserved system columns (`projectRegistration`) |
| `rate-limit.ts` | Per-worker sliding window in front of the authoritative SQL limit |
| `inbox.ts` | Tabs, badges, attention sort, `availableActions`, `canEditAnswers`, reference formatting, CSV export, `duplicateReportFromEvents` |
| `import-csv.ts` | CSV parse → header mapping → coerce → validate → per-row status, `importRowSubject`, `applyExistingMatches`, `selectImportRows` |
| `duplicate-resolution.ts` | Phase 2.6 resolution engine: legal actions per status, `planDuplicateResolution`, additive `planMergeAnswers`, `duplicateMatchViews` |
| `reports.ts` | `buildRegistrationReport` over a pre-aggregated snapshot |
| `analytics.ts` | `buildRegistrationAnalytics` — funnel, trend, source and duplicate mix |
| `index.ts` | The module's public surface; consumers import from here |

---

## 4. Data (`db/migrations/`)

| Migration | Adds |
|---|---|
| `20260803000100_registration_forms.sql` | `registration_forms`, `registration_form_fields`, versioning, capacity/waitlist settings |
| `20260803000200_registrations.sql` | `registrations`, `registration_events` (append-only audit), reserved enums, grants + RLS |
| `20260803000300_public_registration.sql` | `public_token` + overview metadata; `public_registration_view`, `public_registration_probe`, `public_submit_registration` |
| `20260803000400_organizer_registration_inbox.sql` | Paginated inbox query, counts, `organizer_review_registration` (single transactional decision path), soft delete, answer edits |
| `20260803000500_registration_hardening.sql` | `organizer_duplicate_candidates`, `organizer_import_registrations`, `organizer_registration_report`, `organizer_resolve_duplicate` |
| `20260803000600_registration_tournament_status_fix.sql` | Tournament status handling for public availability |
| `20260803000700_portable_public_token.sql` | Portable `public_token` resolution |
| `20260804000100_registration_confirmation.sql` | Phase 4 confirmation engine support |
| `20260810000000_remove_ocr_subsystem.sql` | Removes the OCR subsystem (ADR-0033) |

Invariants:

- No stored aggregates. No `waitlist_position`, no `registration_count`
  (ADR-0003, ADR-0027 §4).
- `anon` holds **no** grant on `registrations`; anonymous access is exclusively
  through `SECURITY DEFINER` functions that return no PII (ADR-0027 §5).
- Every public-schema table carries explicit grants plus RLS scoped to the
  organization.
- Migrations are additive and ordered; `registration_number` stays reserved and
  nullable.

---

## 5. Services (`src/services/registration/`)

| File | Surface |
|---|---|
| `registrationForms.{schema,functions}.ts` | Load bundle, save draft, publish (server re-normalizes + re-compiles), close, reopen, list |
| `publicRegistration.{schema,types,functions,queries}.ts` | Anonymous read of a published form and submit; answers re-validated server-side; status resolved from live counts |
| `registrationInbox.{schema,functions}.ts` | Paginated inbox, detail (+ stored duplicate report + timeline), single and bulk review, soft delete, answer edits |
| `registrationHardening.{schema,functions}.ts` | `previewRegistrationImport`, `importRegistrations`, `getRegistrationReport`, `resolveDuplicate` |

Server rules:

- Every organizer function runs behind `requireSupabaseAuth`; RLS applies as the
  user. No service-role reads on ordinary paths.
- CSV is always **re-parsed and re-scored on the server** before a write; the
  preview the organizer saw is advisory.
- Writes go through the SQL functions so status change, enrollment, audit event
  and waiting-list promotion can never drift apart.

---

## 6. UI

**Tournament integration (Phase 2.6)** — Registration is a first-class part of
the tournament workspace; no registration surface requires a hand-typed URL.

| Surface | File | Role |
|---|---|---|
| Header menu | `components/tournaments/RegistrationMenu.tsx` | Primary entry point: Form builder, Public registration page, Organizer inbox, Reports (`/registrations?panel=reports`), Registration settings; shows form status and the pending count |
| Dashboard tab | `components/registration/RegistrationWorkflowPanel.tsx` | "Registration" tab on `tournaments.$slug`: the Build → Publish → Share → Review workflow with per-step state, counts, enable/disable and the public link |
| Edit tournament | `components/tournaments/TournamentForm.tsx` | Registration section: enabled toggle, linked form and version, status, public URL with copy, jump to builder |
| Shared link control | `components/registration/PublicRegistrationLink.tsx` + `lib/registration/public-link.ts` | Single source of the `/register/:token` URL, copy and open actions |
| State | `hooks/useTournamentRegistration.ts` | One hook for form, status, counts, enabled state and toggling, shared by header, tab and settings |

**Builder** — `routes/_authenticated/tournaments_.$slug.registration.tsx` with
`components/registration/builder/*`: three-pane desktop layout collapsing to
sheets on mobile, drag-and-drop plus keyboard reordering, live preview, settings,
templates, explicit Save draft / Publish / Close / Reopen.

**Public form** — `routes/register.$token.tsx` with
`components/registration/public/*`: Tournament → Registration → Review →
Confirmation, engine-backed live validation, honeypot, reference number on
confirmation.

**Inbox** — `routes/_authenticated/tournaments_.$slug.registrations.tsx` with
`components/registration/inbox/*`:

| Component | Role |
|---|---|
| `RegistrationInbox.tsx` | Container: tabs, filters, pagination, selection, all mutations |
| `InboxTable.tsx` / `InboxCards.tsx` | Desktop table / mobile cards |
| `InboxFilters.tsx`, `InboxBadges.tsx`, `CapacityPanel.tsx` | Filtering and engine-derived presentation |
| `BulkActionBar.tsx`, `RejectDialog.tsx` | Bulk decisions; rejection reason capture |
| `RegistrationDetailPanel.tsx`, `RegistrationTimeline.tsx` | Review panel and audit trail |
| `DuplicateReportCard.tsx` | Stored duplicate report, "Approve anyway", "Resolve duplicate" |
| `DuplicateResolutionDialog.tsx` | Phase 2.6 resolution dialog (below) |
| `hardening/RegistrationImportDialog.tsx` | CSV import: upload → preview → commit → per-row report |
| `hardening/RegistrationReportsPanel.tsx` | Reports and analytics |

### Duplicate Resolution dialog

`DuplicateResolutionDialog` presents the four resolution actions and owns no
rules of its own:

- The option list, its labels, and whether each option is **available** come
  from `duplicateResolutionOptions(status)`, which asks the Phase 2.2 status
  machine. An action SQL would refuse is disabled and shows the machine's own
  reason.
- Matched candidates come from `duplicateMatchViews(report)` — the stored report
  written at detection time, never re-scored in the browser.
- `planDuplicateResolution` validates the pending choice (note required for
  reject, merge target required for merge) and gates the confirm button. The
  `resolveDuplicate` server function re-runs the same function before writing.
- Merge is additive: the earlier registration keeps every answer it has and only
  gains what it is missing; conflicts are reported in the success toast, never
  silently overwritten.

| Action | Effect | Requires |
|---|---|---|
| Approve anyway | Reviewed entry → `approved` | — |
| Reject duplicate | Reviewed entry → `rejected` | Reason |
| Merge registrations | Fill gaps in the earlier entry, reviewed entry → `cancelled` | Merge target |
| Keep both | Dismiss the flag; no status change | — |

---

## 7. Guarantees

- **One validation authority.** `buildRegistrationSchema` compiles the same
  schema for the builder preview, the public form and the server write path.
- **One transition authority.** `evaluateTransition` decides legality; the UI
  only renders its verdict, and SQL enforces it again.
- **Duplicates warn, never reject.** A flagged submission is stored with its
  report; only an organizer resolves it.
- **Nothing aggregate is stored.** Capacity, waiting-list positions, counts,
  reports and analytics are derived on read.
- **PII stays server-side.** No `anon` grant on `registrations`; the public
  duplicate probe is an existence oracle only.
- **Bounded intake.** CSV uploads are capped (2 MB / 10,000 rows) before the
  parser runs, and submissions are rate limited in the worker and in SQL.

---

## 8. Tests

`tests/registration/`: `foundations`, `field-registry`, `validation`, `status`,
`duplicate-scoring`, `capacity`, `builder`, `templates`, `public-submission`,
`inbox`, `import-csv`, `hardening`. They cover the engine contract, malformed
configuration, conditional visibility/requirement, transition legality and
reachability, duplicate scoring and policy mapping, capacity and waitlist edges,
CSV mapping and row status, resolution legality and merge behaviour, and report
and analytics derivation.

---

## 9. Reserved / not implemented

`photo`, `signature` and `payment_screenshot` field types (reserved in the
palette, rejected by the compiler); the `checked_in` status;
`registration_number` generation; event-level shared registration;
notifications. Each is schema- or registry-ready so the corresponding roadmap
phase needs no migration to the existing shape.

`approval_mode = 'on_payment'` and the `payment_pending` status are **live** as
of Phase 3.5 / Phase 4: payments are verified by an organizer and gate approval.
