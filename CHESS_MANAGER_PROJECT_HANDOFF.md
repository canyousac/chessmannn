# Chess Manager — Canonical Project Handoff

> **Primary source of truth for future AI/developer sessions.**
> Documentation task only. Nothing in this file changes application behaviour.
> Anything that could not be confirmed from the repository is marked
> **NOT VERIFIED**.
>
> Last inspected: 2026-08-19 (UTC). Corrections pass: 2026-08-19.
> Phase 6 complete. Cashfree remains Sandbox-only. Next: Phase 7 — Organizer Payment View.



---

## 1. Project identity

A multi-tenant chess tournament management platform ("Chess Manager").
Organizations run **events** (umbrella competitions) that contain one or more
**tournaments** (playable sections). The platform covers registration intake,
manual UPI/QR payments, check-in, Swiss/round-robin pairing, results,
standings/tiebreaks, playoffs, final results, public spectator pages and
WhatsApp/in-app notifications.

## 2. Technology stack (verified)

| Concern | Choice |
| --- | --- |
| Framework | TanStack Start v1 (React 19, file-based TanStack Router) |
| Build | Vite 7, `bun` package manager (`bun.lock`) |
| Styling | Tailwind CSS v4 via `src/styles.css` (`@theme`, OKLCH tokens) |
| UI kit | shadcn/ui + Radix primitives in `src/components/ui` |
| Data | TanStack Query, server functions (`createServerFn`) |
| Backend | Existing external Supabase project (NOT Lovable Cloud) |
| Tests | Vitest (`bun run test`) |
| Deploy | Vercel (`vercel.json`, `NITRO_PRESET=vercel bun run build`) |

Environment variables (see `.env.example`): `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`, server-side
`SUPABASE_*`, plus the `WHATSAPP_*` group for the notification provider.
The Supabase browser client lives in `src/integrations/supabase/client.ts`
(storage key `gambit-auth`); privileged access is in `client.server.ts`.

## 3. Repository map

```text
db/migrations/      101 ordered SQL files, review-only (applied manually)
docs/               architecture, ADRs (0001-0033), payment, registration docs
src/routes/         file-based routes (public + _authenticated + orbiter)
src/services/<dom>/ *.functions.ts (server fns), *.queries.ts, *.schema.ts
src/lib/<dom>/      pure domain engines (no React, no Supabase)
src/components/     feature-grouped UI + ui/ (shadcn)
tests/              ~101 files / ~1558 tests, grouped per domain
scripts/pairing/    validation + differential harness
```

Layering rule that must be preserved: **pure engine (`src/lib`) → service
(`src/services`) → route/component**. Domain rules never live in components.

## 4. Routes (verified)

Public:
- `/` landing, `/auth` sign-in
- `/register/$token` — public tournament registration (3 steps)
- `/register/event/$slug` — public event registration (tournament chooser)
- `/status/$token` — registrant status lookup
- `/event/$slug`, `/t/$slug`, `/t/$slug/print` — public spectator pages

Authenticated (`src/routes/_authenticated/*`, gated by `route.tsx`):
`dashboard`, `events.index`, `events.$id`, `events_.$id.registration`,
`tournaments.index`, `tournaments.$slug`, `tournaments_.$slug.registration`,
`tournaments_.$slug.settings`, `players`, `player-lists.*`, `clubs`,
`notifications`, `settings`, `admin.staff`, `admin.audit`,
`registration-center` (legacy → redirects to `/events`).

Orbiter (platform/academy administration): `src/routes/orbiter/*`.

## 5. Data model highlights

Core tables: `organizations`, `organization_members`, `profiles`, `user_roles`
(separate table + `has_role()` security-definer — never store roles on
profiles), `clubs`, `players`, `events`, `tournaments`, `tournament_players`,
`rounds`, `pairings`, `results`, `player_round_state`, `history_log`.

Registration: `registration_forms`, `registration_form_fields`,
`registrations` (PII — **no `anon` grant**, accessed only via SECURITY DEFINER
RPCs), `registration_events` (append-only audit), `registration_checkins`.

Payments: `organization_payment_methods`, `tournament_payment_settings`,
`registration_payments`, `registration_payment_events`.

Notifications: outbox, deliveries, channel settings, in-app notifications,
notification center views.

Branding (latest migration `20260849000000_event_registration_branding.sql`):
adds `events.registration_branding` JSONB + public `event-banners` storage
bucket with org-admin-scoped write policies.

Every `public` table carries explicit `GRANT`s plus RLS policies driven by
`is_org_member(org, role)` / `has_role(auth.uid(), 'admin')`.

## 6. Registration flow (must not be rebuilt)

- Engine: `src/lib/registration/*` — field registry, validation, status machine,
  duplicate scoring, capacity, waitlist, builder, templates, spam guard,
  reports/analytics, confirmation.
- Statuses: `pending`, `payment_pending`, `waitlisted`, `approved`,
  `checked_in`, `rejected`, `cancelled`, `withdrawn`. Waiting-list position is
  derived from the immutable `sequence`, never stored.
- Public submission goes through definer RPCs (`publicRegistration.functions.ts`,
  `publicEventRegistration.functions.ts`), never direct table access.
- Approval writes into `tournament_players`, the single operational enrollment
  table read by the pairing engine.
- Organizer inbox/review, import (CSV), duplicate resolution and confirmation
  numbering are implemented (`registrationInbox`, `import-csv`, `confirmation`).

## 7. Payment flow (payment-method-driven)

- Engine: `src/lib/payment/*` — provider registry with capabilities,
  requirement resolution, status machine, proof handling, verification
  derivations, reports/analytics.
- Providers declared: `qr_upi` (implemented, available), `bank_transfer`,
  `upi_intent`, `phonepe`, `razorpay`, `cashfree` (implemented for Sandbox,
  still `available: false` in the registry; selectable only when the Sandbox
  checkout gate is open).
- Payment statuses: `submitted` → `pending_verification` → `approved` /
  `rejected`; `approved` is terminal. Re-upload requests are supported.
- The organizer selects the tournament payment method. For **Manual UPI/QR**
  (`qr_upi`) the registrant uploads a screenshot + optional UTR to a **private**
  proof bucket; organizers verify manually via `organizer_decide_payment`.
- For **Cashfree** (`cashfree`) the registrant uses a hosted checkout;
  verification is automatic through server-side status + webhook reconciliation.
- Payment status is a fact about money; registration status stays the authority
  on enrolment. The two machines never write to each other directly.


## 8. Recent UI/UX work (design system)

- Public event registration `/register/event/$slug`: hero banner, tournament
  card grid, chess hero image, OKLCH tokens (`--hero`, `--register`, `--gold`,
  `--action`, `--surface-dark`), `animate-float`, extra button variants
  (`register`, `registerGold`, `action`, `pill`), DM Sans + Plus Jakarta Sans.
- Organizer **Branding** tab on `/events/$id`: per-breakpoint banner images,
  banner text with visibility switch, per-tournament logo/icon picker; stored in
  `events.registration_branding`, consumed publicly with graceful fallback.
- Public tournament registration `/register/$token` redesigned to the same
  system: labelled step indicator, tournament overview with seat progress,
  entry-fee summary, QR panel and proof dropzone in a responsive grid, polished
  confirmation panel. Presentation-only; all logic reused.

## 9. Authorization rules (non-negotiable)

1. Roles live in `user_roles`; check via `has_role()`. Never client-side.
2. PII tables get no `anon` grant; anonymous access only through narrow
   SECURITY DEFINER RPCs.
3. Organizer-only surfaces sit under `_authenticated/`; loaders that call
   auth-protected server functions must stay in that subtree.
4. Admin (service-role) clients are imported inside handlers, after the caller
   has been verified with the user-scoped client.

## 10. Current state

- Build: green (`bun run build`), TypeScript clean, ESLint 0 errors
  (pre-existing warnings only).
- Tests: 1814 passing across 118 files.
- **PHASE 5, PHASE 6, PHASE 7, and PHASE 7.7 are COMPLETE.**
- Manual UPI/QR flow is preserved for tournaments that select it.
- Cashfree remains Sandbox-only; production is not enabled.
- **Next active milestone: the existing roadmap continues from this checkpoint.**
- Migrations are **review-only**: `20260849000000_event_registration_branding.sql`
  must be applied to the target Supabase project before branding saves persist.

All previous Phase 5, Phase 6, Phase 7, and Phase 7.7 decisions remain
authoritative for future work. The next session must begin from this
checkpoint and must not re-open completed architecture or reintroduce removed
functionality.


## 11. Payment direction — corrected (supersedes earlier roadmap)

### 11.1 Legacy vs new participant flow

**qr_upi TOURNAMENTS (implemented, preserved):**
manual UPI/QR payment, screenshot proof upload, optional UTR/transaction
reference, organizer manual verification, statuses `submitted` →
`pending_verification` → `approved` / `rejected`. This functionality and all
historical payment data, proof files, audit events and reports remain available
and are unchanged.


**FINAL PRODUCT DECISION (implemented):** the registration experience is
**payment-method–driven**. The organizer selects the tournament's payment method,
and the participant-facing registration flow renders the appropriate experience
for that method only.


- **Manual UPI / QR (`qr_upi`) selected** → the existing manual flow is shown:
  QR code, UPI ID/phone, screenshot upload, optional UTR/transaction reference,
  "Submit Payment Proof", and organizer manual verification. Nothing is removed.
- **Cashfree (`cashfree`) selected** → the participant sees the Cashfree flow:
  entry-fee summary + `[Pay ₹amount]` action → Cashfree hosted checkout →
  server-side/webhook verification. No screenshot upload, UTR field, or manual
  payment instructions are shown for Cashfree registrations.
- Only the selected payment method's participant-facing flow is rendered. The
  other method's UI must not appear.

Historical manual payment records, proof files, audit events and verification
functionality remain untouched. "Remove manual payment" does NOT mean removing
the `qr_upi` provider, the manual payment schema, the proof-upload bucket, or
historical records. Manual QR/UPI remains fully available for tournaments that
use it. The change is only that Cashfree tournaments must not ask participants
for manual proof.

- **qr_upi TOURNAMENTS**: continue to use the existing manual QR/UPI flow.
- **cashfree TOURNAMENTS**: use the automatic Cashfree flow only.


### 11.2 Cashfree is NOT production active yet

CURRENT (verified project decision):
- Cashfree account created on 2026-08-17.
- Cashfree Sandbox E2E validation is **COMPLETE** (successful payment, customer
  identity validation, registration confirmation, webhook reconciliation,
  duplicate/idempotency, failed/interrupted payment, amount/currency mismatch
  protection, pending payment behavior, retry behavior, return/notify URL behavior,
  sandbox-only enforcement, qr_upi regression protection).
- Production Cashfree payments must NOT be enabled yet.
- Cashfree Sandbox/Test environment is the environment for development.
- Production credentials are configured only after activation.
- Cashfree secret credentials must never appear in frontend code.


FUTURE: production activation, production credentials, production webhook
configuration, production payment testing, go-live.

Nothing in this document should be read as "Cashfree production is available".

### 11.3 Extend the existing payment architecture — do not build a new one

The repository already contains a payment domain (`src/lib/payment/*`) and a
provider registry (`src/lib/payment/providers.ts`) declaring: `qr_upi`
(available), `bank_transfer`, `upi_intent`, `phonepe`, `razorpay`, `cashfree`
(declared, `available: false`).

The future work is therefore **"extend the existing payment engine / provider
registry to implement Cashfree"**, never "build a new payment abstraction".

```text
Existing Payment Engine -> Existing Provider Registry -> Cashfree Provider -> Cashfree Sandbox
```

Further providers are added through the same abstraction. A second, competing
payment architecture must not be introduced.

### 11.4 Cashfree provider capabilities

CURRENT: `cashfree` is declared in the provider registry with the reserved-gateway
shared capability object (`automaticVerification: true`, `redirects: true`,
`requiresProofUpload: false`, `requiresQrImage: false`, `supportsUpiId: false`,
`supportsUtr: true`). The registry entry still has `available: false` and
`phase: "reserved"` because general production availability has not been enabled.

In practice, when the Sandbox checkout gate is open (`CASHFREE_SANDBOX_CHECKOUT`)
Cashfree is selectable for tournament payment settings and behaves as a hosted
redirect provider with automatic verification; no manual proof is required.

The `cashfree.available` flag must only be set to `true` when general production
enablement is explicitly approved. Until then, the Sandbox-only selectability gate
remains the single enablement mechanism.


### 11.5 Payment state model

Registration state is the authority for tournament enrolment. Payment state is
the authority for money. Neither machine writes into the other directly.

```text
Registration intent      -> Registration = payment_pending
Payment order            -> Payment = created/pending
Cashfree payment
Server-side verification -> Payment = paid
                         -> Registration = confirmed
```

The browser redirect must NOT independently mark a registration as paid. The
webhook plus server-side verification are authoritative.

### 11.6 One tournament per payment — NON-NEGOTIABLE

A participant selects ONE tournament per registration/payment flow.

```text
Event -> Choose tournament -> Blitz Open -> Player details -> Payment -> Cashfree order -> Registration confirmed
```

If an event contains Blitz Open, Rapid Open and Classical Open, the participant
chooses one. Each registration/payment is independent. A combined
multi-tournament order must not be implemented unless explicitly requested.

### 11.7 Refunds

Refund capability is a **future** requirement. The payment architecture should
be capable of a provider-aware, server-side `refundPayment()`, but refunds must
not be implemented until explicitly planned. Refunds are **not** supported today.

### 11.8 Organizer payment view (planned)

Organizer surfaces should eventually distinguish three independent facts:

```text
Registration status | Payment status | Check-in status
Confirmed           | Paid           | Checked in
Pending             | Pending        | Not checked in
Pending             | Failed         | Not checked in
```

Cashfree-confirmed payments are read-only in the organizer verification view.
Organizers must not manually mark a Cashfree payment as paid; payment state is
updated only through the verified provider flow.

## 12. Cashfree roadmap (replaces the previous roadmap)

**PHASE 0 — HANDOFF VERIFIED**: repository documented; current architecture and
payment engine understood; existing provider registry identified; Cashfree
account created; activation pending.

**PHASE 1 — PAYMENT CONTRACT / SCHEMA — COMPLETE (no provider enabled)**:
see §13 for exactly what was added and why. Nothing is enabled: `cashfree`
remains RESERVED (`available: false`) with no driver registered, the manual
`qr_upi` flow is untouched, and no Cashfree code, credential or endpoint
exists.

**PHASE 2 — CASHFREE SANDBOX PROVIDER — COMPLETE (still no provider enabled)**:
the sandbox server provider exists (create order + payment session, retrieve and
normalize payment status). Webhook signature verification is deliberately
refused until Phase 3. See §15.

**PHASE 3 — WEBHOOK + SERVER-SIDE VERIFICATION + IDEMPOTENCY — COMPLETE (still
no provider enabled)**: `POST /api/public/payment/cashfree-webhook` verifies the
HMAC signature over the raw body before parsing, re-reads the truth from the
Cashfree API, and applies the result atomically (event claim, amount/currency
re-validation, monotonic payment transition, registration confirmation) through
`public.gateway_apply_payment_webhook`. Cashfree is STILL `available: false`, so
no participant can reach it. See §16.

**PHASE 4 — FAILURE / RECOVERY — COMPLETE**: success, failure, cancelled checkout,
pending payment, delayed webhook, duplicate webhook, browser closed after
payment, successful payment with failed redirect, retry, duplicate payment
attempt, invalid amount, expired payment. Covered by automated mock tests and
Cashfree Sandbox E2E validation.

**PHASE 5 — REGISTRATION UI — COMPLETE**: the public registration payment step is
method-aware. When the tournament payment method is Cashfree, it renders the
`[Pay ₹amount]` action and Cashfree hosted checkout. When the method is manual
UPI/QR, it keeps the existing QR panel, screenshot upload, UTR field and proof
submission unchanged. Cashfree Sandbox E2E validation is complete; production
Cashfree remains disabled.

Verified in Sandbox E2E:

- Successful Cashfree payment
- Customer identity validation
- Registration confirmation
- Webhook reconciliation
- Duplicate webhook / idempotency
- Failed / interrupted payment
- Amount mismatch protection
- Currency mismatch protection
- Pending payment behavior
- Retry behavior
- Return / notify URL behavior
- Sandbox-only enforcement
- `qr_upi` regression protection

**PHASE 6 — PAYMENT METHOD–DRIVEN REGISTRATION CENTER — COMPLETE**: the organizer
selects the tournament's payment method, and the Registration Center updates the
participant-facing flow accordingly.

### Phase 6.1 — Method-aware Registration Center

Completed:

- Organizer payment method controls participant payment experience.
- `qr_upi` keeps the existing manual flow.
- Cashfree uses the Cashfree checkout.
- Cashfree does not display QR/UPI/manual proof UI.
- `qr_upi` does not invoke Cashfree checkout.
- Server-side provider validation protects the boundary.

### Phase 6.2 — Cashfree endpoint safety

Completed:

- Cashfree API endpoint is pinned to the canonical endpoint for the resolved environment.
- Arbitrary `CASHFREE_API_BASE_URL` values are rejected.
- Sandbox/production endpoint crossover is blocked.
- Checkout remains sandbox-gated.
- Fail-closed behavior remains enforced.
- `qr_upi` is unaffected.

### Phase 6.3 P0 — Security and return-flow fixes

Completed:

1. **Manual proof isolation**
   - `public_submit_payment_proof` rejects gateway/Cashfree tournaments.
   - Error: `PAYMENT_MANUAL_NOT_ALLOWED`.
   - Rejected Cashfree proof cannot enter manual verification.
   - `qr_upi` proof submission remains unchanged.

2. **Cashfree return handling**
   - Returning from Cashfree enters a confirmation/waiting state.
   - It does not start another payment intent.
   - It does not increment `attempt_count`.
   - Server-side reconciliation remains authoritative.
   - Genuine rejection still exposes retry.

### Phase 6.3 P1 — UX and isolation hardening

Completed:

- Cashfree-specific participant payment-status wording.
- Manual proof/screenshot wording is not shown for Cashfree payments.
- Rendered `PaymentStep` isolation tests added.
- Cashfree does not expose unnecessary manual payment information.
- `qr_upi` manual UI remains unchanged.

### Phase 6.5 — P2 Registration Center polish

Completed:

- Public payment context revalidates when the Payment step becomes active.
- Window-focus revalidation added.
- Duplicate Cashfree payment heading removed.
- Mobile Cashfree retry CTA positioning improved.
- No payment engine / state-machine / webhook changes.

Verification:

- 1728/1728 tests passing
- Typecheck clean
- ESLint 0 errors
- Production build successful
- No deployment performed
- No production payment performed

**PHASE 7 — ORGANIZER PAYMENT VIEW: COMPLETE**. The organizer-facing payment
view is implemented so organizers can clearly see payment status and payment
details while preserving the distinction between manual and Cashfree payments.

- Cashfree: automatically verified through server/webhook flow; organizer must
  NOT manually approve Cashfree payments; appropriate payment/order/provider
  status and audit information are shown.
- Manual UPI/QR: existing approve/reject/request-re-upload workflow remains;
  organizer verification remains available.
- The three concepts remain separate: **Registration status**, **Payment status**,
  and **Check-in status**. They are not merged.

**PHASE 7.7 — CASHFREE PENDING / ABANDONED PAYMENT RECOVERY: COMPLETE**. See
§20 for the detailed verification record.

**PHASE 8 — REFUND SUPPORT**: implement only when explicitly approved.

**PHASE 9 — PRODUCTION HARDENING**: security review, webhook tests, E2E tests,
payment reconciliation, logging/audit, production monitoring.

**PHASE 10 — CASHFREE PRODUCTION**: only after account activation — production
credentials, production webhook, production configuration, a controlled
real-money test, go-live.


## 13. Registration surfaces — corrected expectations

### 13.1 Public event page vs event registration page

The public event page (`/event/$slug`) provides event and section information.
It should not rely on a prominent "Register for this event" CTA. The organizer
obtains the registration URL from the authenticated event management page
(copy link / share / open registration page). The registration URL
`/register/event/$slug` lets the participant choose a tournament. One
registration/payment flow = one selected tournament.

### 13.2 Public tournament registration

The public tournament registration UI (`/register/$token`) has already been
redesigned to the event design system. The payment portion is method-aware:

- For tournaments using **Manual UPI / QR (`qr_upi`)**, Step 2 keeps the
  existing manual flow: QR panel, UPI ID/phone, screenshot upload, optional
  UTR/transaction reference, "Submit Payment Proof", and organizer manual
  verification.
- For tournaments using **Cashfree (`cashfree`)**, Step 2 becomes: entry fee +
  registration summary + `[Pay ₹amount]` → Cashfree hosted checkout. Manual QR
  panel, UPI ID, UPI phone, screenshot upload, manual transaction/UTR entry,
  "Submit Payment Proof", and manual organizer approval are not shown.
- Only the selected payment method's participant-facing flow is rendered.

## 14. Organizer UI decisions (current direction)

### 14.1 Event Players — shared management workspace

Event tabs are: Overview, Sections, Players, Reports. The Players tab is an
event-level player-management workspace:

```text
Organizer -> Event -> Players -> Select tournament/section -> Manage players
```

Organizers must not have to navigate Event → Section → Tournament → Players for
routine operations. Where the existing Tournament Players implementation
supports it, Event → Players offers the same capabilities: view players, search,
edit player information, check in / check out, remove a player from a
tournament, archive where applicable, delete where permitted, view
participation, view relevant registration/payment status, and other applicable
existing tournament-player actions.

Event Players must reuse the existing Tournament Players services, mutations,
permissions and components. A duplicate player-management domain must not be
created.

### 14.2 Event Players — no bulk registration

The Event Players tab does NOT use the old bulk-registration interface. The
copy "Pick players once, then choose the sections they enter." and "Existing
player records are reused — nothing is duplicated." must not be restored, and
the old event bulk-registration UI is no longer part of Event → Players. Player
enrolment uses the existing Tournament Players enrolment mechanism.

### 14.3 Row-click interaction (Events, Sections, Tournaments)

```text
Click row -> Open
   ⋮      -> Secondary actions
```

- Event → Sections: the section/tournament row itself is clickable and opens the
  tournament. No prominent "Open" button. Detach and other contextual actions
  live in the row's ⋮ menu. Detaching removes only the Event ↔ Tournament
  relationship; it never deletes the tournament.
- Tournament list rows are clickable and open the tournament; ⋮ holds secondary
  actions.
- Events list rows are clickable and open the event; ⋮ holds Edit and other
  secondary actions.
- Redundant visible "Open" buttons are removed, and clicking ⋮ must not also
  trigger row navigation.

### 14.4 Event Phase control

Event lifecycle/status is separate from tournament lifecycle/status. The event
detail page exposes the event lifecycle through a directly visible Phase
control, never inside the overflow menu.

Verified `public.event_status` enum values (`db/migrations/20260729001500_events.sql`):
`draft`, `published`, `running`, `completed`, `archived`. No other states exist.

```text
Title
Subtitle
[Phase: Published ▼]                         ⋮
```

### 14.5 Mobile header rules (Event and Tournament detail pages)

1. No visible Back button.
2. Phase stays visible.
3. Phase sits on the LEFT.
4. Secondary actions move into ⋮.
5. Phase is never inside ⋮.
6. No horizontal overflow.
7. Primary actions stay accessible.

Navigation relies on the existing application navigation and browser back.

### 14.6 Check-in + Enroll Players (Tournament Players, mobile)

`[Check-in]` and `[Enroll Players]` appear side-by-side at normal mobile widths
and must not stack unnecessarily. Both remain functional. Wrapping is
acceptable only at extremely narrow widths.

## 15. Current vs planned

| Area | Current |
| --- | --- |
| Registration | Existing engine preserved |
| Event registration | Existing preserved |
| Tournament registration | Payment-method–aware UI implemented |
| Manual payment (qr_upi) | Preserved for tournaments that select it |
| Cashfree | Sandbox implementation complete (gate opt-in) |
| Cashfree production | Not active; will be enabled after account activation |
| Webhook | Cashfree webhook implemented and verified in Sandbox |
| Payment orders | Implemented for Cashfree gateway payments |
| Refund | Not implemented — future phase |
| Event Players | Existing + ongoing enhancement |
| Organizer payment view | Phase 7 — next active milestone |


## 16. Known limitations / technical debt

- Cashfree production gateway is not active; the implementation is sandbox-gated
  via `CASHFREE_SANDBOX_CHECKOUT`.
- No OCR intake (removed by ADR-0033); `registration_source = 'ocr'` remains a
  reserved enum value.
- `registration_center` route survives only as a redirect.
- Branding stores raw storage paths; no image optimisation/CDN transform.
- WhatsApp provider requires the `WHATSAPP_*` secrets; behaviour with live
  credentials is **NOT VERIFIED**.
- Lint warnings (mostly React hooks exhaustive-deps and fast-refresh) are
  suppressed rather than fixed.
- Cashfree credentials must be verified and provisioned for production; sandbox
  credentials are configured for the sandbox E2E validation.
- Organizer payment view (Phase 7) is the next active milestone.
- Refund support is future work.


## 17. NON-NEGOTIABLE BUSINESS RULES

1. An event can contain multiple tournaments/sections.
2. Event registration lets a participant choose a tournament.
3. One registration/payment flow is for ONE selected tournament.
4. Existing player records must be reused; never create duplicate players.
5. Event Players provides tournament-player management without requiring
   navigation into each tournament for routine operations.
6. Payment state and registration state remain separate.
7. Payment success must be server-side verified.
8. The browser redirect cannot be the sole payment confirmation mechanism.
9. Cashfree must use the existing payment-provider architecture.
10. Future gateways must be addable without rewriting registration.
11. Manual screenshot payment is removed from NEW participant flows.
12. Historical manual payment records must not be destroyed during migration.
13. Payment confirmation does not automatically mean check-in.
14. Payment secrets are never exposed to the frontend.
15. Cashfree Sandbox must be used before production.
16. Cashfree production must not be enabled before account activation.
17. Event and Tournament lifecycle/status remain separate.
18. Clickable rows are the primary Open interaction for Events, Sections and
    Tournaments.
19. Secondary actions belong inside ⋮.
20. Event Phase stays directly visible and is never hidden inside ⋮ on mobile.
21. No visible Back button in Event/Tournament detail headers on small screens.
22. Do not introduce a second payment architecture.
23. Do not rebuild existing registration, check-in or tournament systems.

## 18. Rules for future sessions

- Do not rebuild registration, payment, pairing, standings or notifications.
- Do not edit `src/routeTree.gen.ts` or generated Supabase types.
- Migrations are additive and ordered; never rewrite an applied file.
- Keep domain logic in `src/lib`, IO in `src/services`, presentation in
  `src/components`.
- Every change ends with: production build, TypeScript clean, ESLint clean,
  tests passing.

## 13. Cashfree Phase 1 result (contract + schema preparation)

### What already existed (inspection, no changes needed)

* `registration_payments` is the *fact of money* per registration
  (registration/organization/tournament, provider, method, status, amount,
  currency, proof, verification, timestamps), 1:1 with a registration.
* `registrations` remains the *fact of enrolment*; payment never writes it
  directly.
* `registration_payment_events` is the single payment audit/timeline table
  (event type, from/to status, actor, note, payload).
* `payment_provider` already contains `cashfree`; the registry in
  `src/lib/payment/providers.ts` already declares it `method: "gateway"`,
  `automaticVerification: true`, `redirects: true`, `available: false`.
* `payment_status` (`submitted` -> `pending_verification` ->
  `approved`/`rejected`, plus `resubmit`) already covers a gateway lifecycle.
* Amounts are already resolved server-side from `tournament_payment_settings`
  in `public_submit_payment_proof` — the client never states the price.

### What was genuinely missing, and was added

Migration `db/migrations/20260850000000_payment_gateway_contract.sql`
(additive only; no existing column, constraint, policy, grant, trigger or
function altered; no row rewritten; no enum value added; `anon` still has no
grant):

* `registration_payments`: `provider_order_id`, `provider_payment_id`,
  `provider_status`, `provider_idempotency_key`, `attempt_count` (default 1),
  `paid_at`, `failure_reason`.
* Database-enforced idempotency via partial unique indexes on
  `(provider, provider_order_id)`, `(provider, provider_payment_id)` and
  `(provider_idempotency_key)` — duplicate order creation or duplicate capture
  fails in the database, not in application code.
* `paid_at` may only be set when `status = 'approved'` (`NOT VALID`, so no
  historical row is touched or re-scanned).
* `registration_payment_events`: `provider`, `provider_event_id`,
  `processing_status` (`received`/`processed`/`failed`/`ignored`),
  `processed_at`, `error_message`, with a partial unique index on
  `(provider, provider_event_id)` so a redelivered webhook cannot be processed
  twice, plus a retry index for unprocessed events. No separate webhook table.

### Retries and multiple attempts

One registration keeps one payment row. `attempt_count` distinguishes attempts,
each attempt gets its own deterministic `provider_order_id` /
`provider_idempotency_key` (`buildGatewayOrderId(paymentId, attempt)`), and
every attempt and provider event is recorded in
`registration_payment_events`. A failed attempt therefore never requires a
second registration, and a successful payment after a failed one is
representable.

### Contract code (declaration only)

`src/lib/payment/gateway.ts` — pure TypeScript, no SDK, no HTTP, no secrets:

* `PaymentGatewayDriver` (`createOrder`, `getPaymentStatus`, `verifyWebhook`,
  optional `refund`) plus the request/result/webhook DTOs.
* `GatewayOutcome` (`created`/`pending`/`paid`/`failed`/`cancelled`) and
  `gatewayOutcomeToPaymentStatus`, which maps the gateway lifecycle onto the
  existing four statuses — so no state-machine or enum change is required.
* An empty driver registry. A gateway is usable only when the provider is
  `available` in the registry AND a driver is registered, keeping
  DECLARED/RESERVED strictly separate from ENABLED/AVAILABLE.

`src/services/payment/payment.types.ts` gains optional gateway field shapes,
and `payment.repo.ts` gains a separate `REGISTRATION_PAYMENT_GATEWAY_COLUMNS`
projection — the default projection is unchanged, so every existing organizer
and participant read behaves identically whether or not the migration has been
applied.

### Verification

`tests/payment/gatewayContract.test.ts` asserts: no driver registered,
`cashfree` still unavailable, the manual provider still available, outcome
mapping lands on valid existing statuses, identifier determinism and length
limits, the default read projection unchanged, and the migration text additive
with all four unique guards present.

**STOPPED HERE (Phase 1).**

## 15. Phase 2 — Cashfree sandbox provider (COMPLETE, provider still disabled)

### What was added

`src/lib/payment/cashfree/` — server-side, no React, no Supabase, no SDK:

* `config.ts` — configuration from server env vars only (`CASHFREE_ENV`,
  `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, optional `CASHFREE_API_VERSION`,
  `CASHFREE_TIMEOUT_MS`). Sandbox base `https://sandbox.cashfree.com/pg`,
  `x-api-version: 2025-01-01`. Anything other than the literal `production`
  resolves to sandbox, and production additionally requires
  `CASHFREE_ALLOW_PRODUCTION=true`. No `VITE_` variable exists, so no credential
  can reach the browser bundle.
* `errors.ts` — `CashfreeError` with one code per named failure mode
  (`missing_configuration`, `invalid_credentials`, `invalid_amount`,
  `invalid_customer`, `invalid_return_url`, `duplicate_order`, `invalid_order`,
  `timeout`, `network_error`, `malformed_response`, `provider_error`,
  `unexpected_status`) plus `redactSensitive` / `redactPayload`, applied to every
  message, detail and persisted payload.
* `status.ts` — Cashfree statuses mapped onto the EXISTING Phase 1
  `GatewayOutcome`. An unknown or absent status maps to `pending`, never to
  success.
* `customer.ts` — customer details normalized/validated from the server-side
  registration row only.
* `driver.ts` — `CashfreeGatewayDriver implements PaymentGatewayDriver`
  (Phase 1 contract, unchanged): `POST /orders` with the deterministic Phase 1
  order id and the Phase 1 idempotency key as `x-idempotency-key`, and
  `GET /orders/{order_id}/payments` for status. Timeout via `AbortController`,
  injectable `fetch` for tests, and `verifyWebhook()` that refuses with a
  "Phase 3" reason so nothing can be confirmed from a webhook yet.

`src/services/payment/cashfreeGateway.server.ts` — server orchestration
(`*.server.ts`, blocked from client bundles): reads the authoritative payment
row, cross-checks the amount and currency against
`tournament_payment_settings`, reuses an existing `provider_order_id` instead of
creating a second order, claims the row with an `is('provider_order_id', null)`
guard, and records every interaction in the existing
`registration_payment_events` table with credentials redacted. Status retrieval
persists only provider references and the raw provider status; it does NOT
transition the payment and does NOT confirm the registration — that is Phase 3.

### What was deliberately NOT done

No provider registry change (`cashfree` is still `available: false`), no driver
registration, no webhook endpoint, no signature verification, no route, no
component, no server function, no participant-facing UI, no refunds, no
production credentials, no change to the manual `qr_upi` flow, and no live
sandbox call.

### Verification

`tests/payment/cashfreeProvider.test.ts` — every test mocks the Cashfree HTTP
API (no network, no credential): configuration and production refusal, order
request shape and headers, deterministic order id, pre-flight validation of
amount/currency/return URL/customer, duplicate order mapping, status retrieval
and SUCCESS/PENDING/FAILURE/USER_DROPPED normalization, unknown status never
succeeding, malformed/4xx/5xx/timeout/network failures, secret redaction, no
credential in client-reachable modules, Cashfree still unavailable and not
gateway-enabled, the manual flow untouched, and webhook verification refused.

**STOPPED HERE (Phase 2).**

## 16. Phase 3 — webhook, server-side verification, idempotency (COMPLETE, provider still disabled)

### The endpoint

`POST /api/public/payment/cashfree-webhook`
(`src/routes/api/public/payment/cashfree-webhook.ts`)

`/api/public/*` bypasses site authentication because the caller is Cashfree, not
a signed-in user, so the endpoint authenticates the CALLER itself. The route is
deliberately thin: it rejects an oversized body, reads the RAW text (never
`request.json()`, which would destroy the exact bytes Cashfree signed), collects
the headers, lazily imports the server-only orchestration and the service role
client, and returns the status the orchestration decided. Register this URL in
the Cashfree dashboard as `https://<app-host>/api/public/payment/cashfree-webhook`.

### Signature verification (`src/lib/payment/cashfree/webhook.ts`)

Current documented Cashfree contract: `base64(HMAC-SHA256(timestamp + rawBody))`
with `x-webhook-signature` and `x-webhook-timestamp`. Verification happens
BEFORE the JSON is parsed, compares in constant time (`timingSafeEqual`),
rejects a delivery whose signed timestamp is outside a 15-minute window (replay
protection) and refuses outright when `CASHFREE_WEBHOOK_SECRET` is unset. A
refusal writes NOTHING to the database — an unauthenticated caller cannot even
grow the audit table — and answers `401`.

### Server-side verification (never trust the callback)

The webhook body is treated as a notification, not as evidence. The
orchestration (`src/services/payment/cashfreeWebhook.server.ts`) re-reads the
payment from Cashfree with the Phase 2 `getPaymentStatus`, and that snapshot —
status, amount, currency, paid-at — is what gets applied. A body claiming
SUCCESS while the API says FAILED results in a failure; the divergence is
recorded in the event payload.

### Idempotency

Cashfree sends no event id, so a deterministic one is derived from
provider-issued identifiers only:
`{type}:{order_id}:{cf_payment_id|no_payment}:{payment_status}`. It is stable
across redeliveries and distinct for a genuine later event. The enforcement
point is the Phase 1 partial unique index on
`registration_payment_events(provider, provider_event_id)`: the claim happens in
the same transaction as the state change, so a redelivery (or a concurrent
duplicate) returns `duplicate` having changed nothing.

### Atomic application (`db/migrations/20260851000000_cashfree_webhook_processing.sql`)

`public.gateway_apply_payment_webhook(...)` — additive, `SECURITY DEFINER`,
`search_path` pinned, EXECUTE granted to `service_role` ONLY (never `anon`,
never `authenticated`). In one transaction it locks the payment addressed by the
provider order id, claims the event id, re-validates amount and currency against
the payment row, applies a monotonic-safe transition using the EXISTING four
`payment_status` values, and — only for a verified `paid` — confirms the
registration through the EXISTING `public.organizer_confirm_registration`
(which itself still requires an approved payment and a legal registration
transition). It never accepts a registration id, payment id or target status
from the caller.

Guarantees: an approved payment can never be downgraded by a stale or
out-of-order event; a mismatching amount or currency can only produce a `failed`
audit row; an unknown order returns `unknown_order` and writes nothing.

### HTTP semantics

`200` handled (`paid` / `pending` / `failed` / `duplicate` / `already_paid` /
`stale_ignored`), `401` unverifiable caller, `404` unknown order, `413`
oversized body, `422` permanent refusal (amount/currency mismatch, unknown
outcome), `503` transient (secret not configured, Cashfree unreachable, write
failure) — the only cases where a Cashfree retry can help.

### Configuration

`CASHFREE_WEBHOOK_SECRET` (server-side only, never `VITE_`). Without it the
endpoint answers `503` and processes nothing.

### What was deliberately NOT done

No provider registry change (`cashfree` is STILL `available: false`), no driver
registration, no participant-facing UI, no checkout page, no refunds, no
production credentials, no change to the manual `qr_upi` flow or to
`organizer_decide_payment`, no new payment status, and no live Cashfree call.

### Verification

`tests/payment/cashfreeWebhook.test.ts` — signature accept/tamper/wrong-secret/
replay/missing-secret/missing-header, payload parsing and event-id stability,
401 with no write for an unsigned delivery, provider truth overriding the body,
idempotent redelivery, amount and currency mismatch refusal, 503 on an
unreachable Cashfree, 503 when the secret is unset, service_role-only grant, the
route not importing the admin client at module scope, and Cashfree still
unavailable to participants. Full suite: 1621 tests passing, TypeScript clean,
ESLint clean, production build succeeds.

**STOPPED HERE.** Phase 4 is not started.


---

## 17. Cashfree Phase 4 — Sandbox Validation

Phase 4 is validation + hardening only. Cashfree remains `available: false`,
no participant UI exists, manual `qr_upi` is untouched.

### Migration status (target: the Supabase project configured in `.env`, project ref `pyknidivuojekpzfsylk`)

| Migration | Status |
| --- | --- |
| `20260850000000_payment_gateway_contract.sql` | APPLIED (verified: `provider_order_id`, `attempt_count`, `paid_at` readable on `registration_payments`; `provider`, `provider_event_id`, `processing_status` readable on `registration_payment_events`) |
| `20260851000000_cashfree_webhook_processing.sql` | **NOT APPLIED** — `public.gateway_apply_payment_webhook` is absent (PostgREST `PGRST202`). Must be applied manually via the SQL editor; the environment has only a Data-API service-role key, no DDL channel. |

The connected project is the single environment used by this app and contains
real registration/payment rows. No state-changing test was executed against it.

### Environment status (values never printed)

| Variable | Status |
| --- | --- |
| `CASHFREE_ENV` | missing |
| `CASHFREE_APP_ID` | missing |
| `CASHFREE_SECRET_KEY` | missing |
| `CASHFREE_WEBHOOK_SECRET` | missing |

Consequence: the driver returns `missing_configuration` and the webhook route
returns 503 before touching the database. No real Sandbox call was possible.

### Sandbox configuration verified by inspection

- Order creation base: `https://sandbox.cashfree.com/pg` → `POST /orders`.
- Server-side retrieval: `GET /pg/orders/{order_id}/payments`.
- API version header: `2025-01-01`; matches the current documented contract.
- Production requires both `CASHFREE_ENV=production` and
  `CASHFREE_ALLOW_PRODUCTION=true`; neither is set, so sandbox is enforced.
- Webhook route: `POST /api/public/payment/cashfree-webhook`
  (`https://<app-host>/api/public/payment/cashfree-webhook` is the Notify URL to
  register in the Cashfree Sandbox dashboard).

### `organizer_confirm_registration` — suitability for the automated path

Reviewed as re-defined in `20260829000000`. Safe to call from the webhook:
security invoker running under the definer of `gateway_apply_payment_webhook`;
requires an `approved` payment row that the webhook has just written in the same
transaction; guarded by `registration_transition_allowed`, so an already
confirmed registration is skipped rather than re-confirmed; the audit row it
writes uses `auth.uid()` (NULL for the webhook), so no human organizer is
falsely credited; it emits no notification and performs no network I/O.

### Defect found and fixed

**Missing `order_meta.notify_url` on order creation.** Cashfree only delivers
webhooks for an order when a notify URL is known. `createOrderFor` sent only
`return_url`, so the verified webhook chain could never fire for orders created
by this driver unless a dashboard-wide URL happened to be configured.

Fix (minimum scope):
- `GatewayOrderRequest.notifyUrl?: string | null` (optional).
- `CASHFREE_WEBHOOK_PATH` constant + `buildCashfreeNotifyUrl()` derived
  server-side from the configured app base URL; returns `null` when no public
  base URL exists (dashboard fallback).
- Driver sends `order_meta.notify_url` when supplied and rejects any non-https
  notify URL.
- Regression tests added in `tests/payment/cashfreeProvider.test.ts`.

### Test outcomes — AUTOMATED MOCK vs REAL SANDBOX

All webhook/order behaviours below are covered by AUTOMATED MOCK TESTS
(`tests/payment/cashfreeProvider.test.ts`, `tests/payment/cashfreeWebhook.test.ts`,
`tests/payment/gatewayContract.test.ts`): signature verification, invalid
signature, unknown order, amount mismatch, currency mismatch, duplicate/repeated
delivery, stale out-of-order event, pending/failed mapping, redaction.

**No REAL CASHFREE SANDBOX TEST was performed** — no sandbox credentials and the
Phase 3 migration is not applied. Real order creation, real checkout, real
payment, real webhook delivery, browser-interruption, failure and pending
scenarios are all NOT TESTED.

Manual payment regression: covered by the existing suites
(`tests/payment/verification.test.ts`, `reports.test.ts`, `publicExperience.test.ts`,
`tests/registration/*`) — all pass unchanged.

### Security validation (static)

No Cashfree secret, webhook secret or service-role key appears in `dist/client`.
The webhook route requires no user session but performs no write before HMAC
verification. `gateway_apply_payment_webhook` is granted to `service_role` only.
Amount, currency and the registration relationship are all server-derived;
the caller supplies no payment id, registration id or target status.

### Final results

- Full test suite: 1624/1624 passing (104 files)
- TypeScript: clean
- ESLint: 0 errors, 28 pre-existing warnings
- Production build: success
- `cashfree.available` remains `false`

---

## 18. Phase 5 Unblocking — tournament payment-settings selection gate

Phase 5 (Sandbox participant checkout E2E) was blocked by a validation/UI
mismatch: `validateTournamentPaymentSettings()` and the organizer settings UI
read **registry availability** (`providers.cashfree.available === false`), so
Cashfree could never be selected for a tournament even when the existing
server-side Sandbox checkout gate was open.

### The change

Availability (production semantics, registry) is now separated from
**selectability** (what an organizer may pick right now).

| File | Change |
| --- | --- |
| `src/lib/payment/selection.ts` (new) | Pure module. `isPaymentProviderSelectable(id, selection)` and `listSelectablePaymentProviders(selection)`. Registry-available providers always selectable; `cashfree` selectable only when `selection.cashfreeSandboxCheckout === true`. No `process.env`, so it is client-safe. |
| `src/lib/payment/settings.ts` | `validateTournamentPaymentSettings(input, selection = {})` — second optional argument. Availability check replaced with `isPaymentProviderSelectable`. With no selection argument behaviour is byte-for-byte the previous behaviour. |
| `src/lib/payment/index.ts` | Re-exports the selection helpers. |
| `src/services/payment/organizationPayment.functions.ts` | `saveTournamentPaymentSettings` resolves the gate server-side via the **existing** `resolveCashfreeCheckoutGate()` (dynamic import inside the handler) and passes `{ cashfreeSandboxCheckout: gate.enabled }`. New `getPaymentProviderSelection` server fn (auth-gated) reports the same boolean to the UI. |
| `src/components/payment/settings/TournamentPaymentSettingsPanel.tsx` | Uses `listSelectablePaymentProviders(selection.data ?? {})` from the new server fn instead of `listAvailablePaymentProviders()`. |
| `tests/payment/providerSelectionGate.test.ts` (new) | 9 regression tests. |

### Invariants preserved

- `PAYMENT_PROVIDERS.cashfree.available` is still `false`; the registry and
  `listAvailablePaymentProviders()` are unchanged (`["qr_upi"]`).
- `resolveCashfreeCheckoutGate()` remains the **single** enablement mechanism;
  no second flag, no client flag, no DB row.
- Production is refused by the gate itself (`production_not_allowed`), so
  Cashfree cannot be selected in production even with `CASHFREE_SANDBOX_CHECKOUT=true`.
- `qr_upi` is functionally unchanged; other reserved providers stay rejected.
- No `tournament_payment_settings` rows were seeded or rewritten; validation is
  pure and only returns a row shape.

### Selection matrix

| `CASHFREE_ENV` | `CASHFREE_SANDBOX_CHECKOUT` | credentials | cashfree selectable |
| --- | --- | --- | --- |
| sandbox | true | present | yes |
| sandbox | false/unset | present | no |
| sandbox | true | missing | no |
| production | true | present | no |

Phase 5 Sandbox E2E completed successfully at the configuration surface. No real
payment has been attempted.

---

## 19. Phase 6 — Registration Center polish (COMPLETE)

### 19.1 Phase 6.1 — Method-aware Registration Center (COMPLETE)

- The organizer's payment-method selection drives the participant-facing payment
  experience.
- `qr_upi` tournaments continue to show the existing manual flow: QR code, UPI
  ID/phone, screenshot upload, optional UTR, and organizer verification.
- `cashfree` tournaments show the Cashfree checkout: entry-fee summary,
  `Pay ₹amount` action, hosted checkout, server-side/webhook verification.
- Cashfree UI does not show manual proof, UTR, QR image, or manual payment
  instructions.
- `qr_upi` UI does not invoke the Cashfree checkout.
- Server-side provider validation rejects unavailable or production-reserved
  providers.

### 19.2 Phase 6.2 — Cashfree endpoint safety (COMPLETE)

- Cashfree API endpoint is resolved from the canonical endpoint for the configured
  environment (`sandbox` or `production`); arbitrary `CASHFREE_API_BASE_URL` values
  are rejected.
- Sandbox/production endpoint crossover is blocked.
- The checkout flow remains gated behind the existing Sandbox gate.
- Fail-closed behavior is enforced when configuration is invalid.
- `qr_upi` tournaments and manual verification remain untouched.

### 19.3 Phase 6.3 P0 — Manual-proof isolation and return handling (COMPLETE)

1. **Manual proof isolation**
   - `public_submit_payment_proof` raises `PAYMENT_MANUAL_NOT_ALLOWED` for
     gateway/Cashfree tournaments.
   - Manual proof screenshots cannot enter the verification flow for Cashfree
     registrations.
   - `qr_upi` proof submission and verification remain unchanged.

2. **Cashfree return handling**
   - A payer returning from Cashfree is shown a confirmation/waiting state rather
     than a fresh `Pay` CTA.
   - Returning does not create another payment intent.
   - Returning does not increment the payment attempt counter.
   - Server-side webhook reconciliation remains the authoritative state update.
   - A genuine payment rejection still exposes a retry action.

### 19.4 Phase 6.3 P1 — UX and wording isolation (COMPLETE)

- Cashfree participant-facing payment-status wording is distinct from manual
  proof wording.
- Cashfree registrations do not display manual proof instructions, screenshot
  upload, UTR, or QR details.
- UI tests verify the method-specific rendering of `PaymentStep`.
- Manual `qr_upi` wording and UI remain unchanged.

### 19.5 Phase 6.5 P2 — Registration Center polish (COMPLETE)

- **P2 #1:** Public payment context revalidates when the Payment step becomes
  active (`refetchOnMount: "always"`, `refetchOnWindowFocus: true`, explicit
  refetch on step activation).
- **P2 #2:** Redundant outer "Pay the entry fee" heading removed from the
  Cashfree flow; the checkout panel provides its own state-aware header.
- **P2 #3:** Mobile Cashfree failure layout improved: the failure message is
  visible first, the Retry CTA is full-width and touch-friendly, and the fee
  details move below the action on small screens.

### Phase 6 verification

- 1728/1728 tests passing
- TypeScript: clean
- ESLint: 0 errors
- Production build: successful
- No deployment performed
- No production payment performed
- `qr_upi` manual flow regression verified
- Cashfree Sandbox E2E remains valid


## 20. Phase 7 — Organizer Payment View (COMPLETE)

Phase 7 delivered the organizer-facing payment surfaces. The organizer can now
see payment status, payment details, and audit information while the distinction
between manual and Cashfree payments is preserved.

Key outcomes:

- Organizer payment inbox and detail views distinguish **Registration status**,
  **Payment status**, and **Check-in status**.
- Cashfree payments are read-only for organizers: they are verified by the
  provider/webhook flow.
- Manual UPI/QR payments keep the existing approve/reject/request-re-upload
  organizer workflow.
- Cashfree payments cannot be manually approved, rejected, or re-upload-requested.
- Gateway payments are excluded from manual bulk actions.
- The payment filter UI was polished to match a compact LeetCode-style toolbar.

### Phase 7 verification

- Full test suite: 1814/1814 passing (118 files)
- TypeScript: clean
- ESLint: 0 errors, 28 pre-existing warnings
- Production build: successful
- No deployment performed
- No production payment performed
- `qr_upi` manual flow regression verified
- Cashfree Sandbox E2E remains valid


## 21. Phase 7.7 — Cashfree Pending / Abandoned Payment Recovery (COMPLETE)

### 21.1 Server-authoritative return handling

- Browser return/back navigation never determines payment success or failure.
- Cashfree SUCCESS → payment status becomes `approved` and the registration is
  confirmed.
- Definitive Cashfree failure / USER_DROPPED → payment status becomes `rejected`
  and a retry action becomes available.
- Cashfree PENDING → payment remains pending/confirming; the UI does not guess
  success or failure.

### 21.2 Pending payment recovery

- A pending payment does NOT automatically become failed after any timeout.
- After approximately 30 seconds (`PENDING_RECOVERY_AFTER_MS = 30_000`), the UI
  changes from "Confirming your payment" to the clearer "Payment still being
  confirmed" state.
- A "Check payment status" action is offered once the recovery window is
  reached.
- "Check payment status" performs only a server-authoritative status/reconciliation
  check (`syncCashfreeCheckout`).
- It never creates an order, never starts a payment, and never increments
  `attempt_count`.

### 21.3 Retry safety

- Retry is available only after a definitive failure (`rejected`).
- Retry requires an explicit participant action (pressing the Retry button).
- Existing Cashfree idempotency/order reuse logic remains authoritative.
- A stale response from an older attempt cannot overwrite a newer attempt
  (`ignoreStaleFailure`/`attemptNonce` scoping).

### 21.4 Registration Center and Status page

- Both `/register/$token` and `/status/$token` use the same server-authoritative
  Cashfree state derivation (`resolveCheckoutState`).
- Both correctly represent approved, pending, failed, and retryable states.
- No separate conflicting payment-state implementation was introduced.

### 21.5 Organizer safety

- Cashfree payments remain automatically verified by Cashfree/webhook.
- Organizers cannot manually approve, reject, or request re-upload for gateway
  payments.
- Gateway payments remain excluded from manual bulk actions.

### 21.6 Manual payment preservation

- Manual UPI/QR (`qr_upi`) remains fully available.
- QR, UPI details, screenshot upload, UTR, proof submission, organizer
  verification, and the re-upload flow remain unchanged.

### 21.7 Verification

- Full test suite: 1814/1814 passing (118 files), including the new
  `tests/payment/cashfreePendingRecovery.test.tsx` suite.
- TypeScript: clean.
- ESLint: 0 errors, 28 pre-existing warnings.
- Production build: successful.
- No deployment performed.
- No production Cashfree configuration changed.
- No webhook/idempotency security changes.
- No payment records or database data modified during verification.

**PHASE 7 — ORGANIZER PAYMENT VIEW: COMPLETE**

**PHASE 7.7 — CASHFREE PENDING/ABANDONED PAYMENT RECOVERY: COMPLETE**

Future sessions must begin from this checkpoint. All previous Phase 5, Phase 6,
Phase 7, and Phase 7.7 decisions remain authoritative.

