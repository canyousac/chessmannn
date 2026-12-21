# Phase 8.0 — Refund Support: Discovery & Design

**Status: DISCOVERY / DESIGN ONLY. No code, migration, schema, configuration,
test or deployment change is proposed for execution in this phase.**

Canonical source of truth: `CHESS_MANAGER_PROJECT_HANDOFF.md`. This document
extends §11.7 ("Refunds are a future requirement") and does not amend any
previously completed phase decision.

---

## 1. Current state (verified by reading the code)

### 1.1 What already exists

| Surface | Current reality |
| --- | --- |
| Contract | `GatewayRefundRequest` / `GatewayRefundResult` and the **optional** `refund?()` method on `PaymentGatewayDriver` (`src/lib/payment/gateway.ts:147-180`) |
| Driver | `CashfreeGatewayDriver` implements `createOrder`, `createOrderFor`, `getPaymentStatus`, `verifyWebhook`. **No `refund()` implementation exists** (`src/lib/payment/cashfree/driver.ts`) |
| Status map | `CASHFREE_PAYMENT_STATUS_MAP` has no `REFUNDED` / `PARTIALLY_REFUNDED` entry; unknown statuses fall back to `pending` (`cashfree/status.ts:38-41`) |
| Payment states | Exactly four: `submitted`, `pending_verification`, `approved`, `rejected` (`types.ts:26`). `approved` is **terminal** (`status.ts:18`) |
| Gateway outcomes | `created / pending / paid / failed / cancelled` — no refunded outcome (`gateway.ts:90`) |
| Schema | `registration_payments` carries `provider_order_id`, `provider_payment_id`, `provider_status`, `provider_idempotency_key`, `attempt_count`, `paid_at`, `failure_reason`. **No refund columns** |
| Audit | `registration_payment_events` (provider, `provider_event_id`, `processing_status`, from/to status, actor, note, payload) — reusable for refund events as-is in shape |
| Webhook | `POST /api/public/payment/cashfree-webhook` → `public.gateway_apply_payment_webhook` (signature-verified, re-reads truth from Cashfree, atomic, idempotent by `(provider, provider_event_id)`) |
| Organizer UI | `src/components/payment/verification/*` — inbox tabs (pending / approved / rejected / needs re-upload), decision dialog, bulk bar, timeline, proof viewer |
| Organizer gating | `allowsManualDecision()` / `PAYMENT_GATEWAY_NOT_MANUAL` block any manual decision on gateway payments; `organizer_decide_payment` enforces the same rule in SQL |

### 1.2 The three hard blockers

1. **`approved` is terminal.** `TERMINAL_PAYMENT_STATUSES = ["approved"]` and no
   transition leaves it. A refund is by definition a post-approval event.
2. **`paid_at is null or status = 'approved'`** check constraint ties settlement
   metadata to the approved status, so "was paid, now refunded" cannot be
   expressed by mutating `status` without touching that constraint.
3. **Manual and gateway refunds are different problems.** A `qr_upi` refund is a
   bank transfer an organizer performs outside the system; a Cashfree refund is
   an API call. One status model must cover both without a second architecture.

---

## 2. Design principles for Phase 8

1. **Extend, do not replace.** Refunds ride the existing provider registry,
   driver contract, payment event table and organizer inbox. No second payment
   architecture (Handoff §17.22).
2. **Refund is a fact about money, not about enrolment.** Registration status is
   never written directly by the refund path (Handoff §11.5, §17.6).
3. **Server-authoritative.** A refund is only real when the provider (or an
   organizer's explicit recorded manual action) says so — never a browser claim
   (§17.7, §17.8).
4. **Manual UPI/QR is preserved untouched.** Manual refunds are *recorded*, not
   *executed*, by the system.
5. **Cashfree stays sandbox-only.** Any refund driver work is exercised through
   `CASHFREE_SANDBOX_CHECKOUT` only. `cashfree.available` stays `false`
   (§11.4, §17.16).
6. **Irreversible and auditable.** Every refund carries actor, reason,
   timestamp, amount, and provider references.

---

## 3. Recommended model: refund as a sibling fact, not a payment status

Three options were considered.

| Option | Description | Verdict |
| --- | --- | --- |
| A | Add `refunded` / `partially_refunded` to `payment_status` | **Rejected.** Enum migration, breaks the terminal-approved invariant, breaks the four-tab inbox, breaks `paid_at` constraint, and loses the fact that money *was* collected. Partial refunds cannot be represented at all. |
| B | Refund columns on `registration_payments` only (`refunded_amount`, `refunded_at`) | Workable for a single full refund; cannot express multiple partial refunds, retries, or a failed refund attempt. |
| C | **A dedicated refund fact table + derived refund state on the payment** | **Recommended.** Mirrors how payments already work: a row per attempt, an audit event per transition, a derived projection for the UI. Handles partial, multiple and failed refunds. |

### 3.1 Proposed shape (design only)

```text
registration_payments (unchanged status machine)
   status = 'approved'            <- stays approved; money WAS collected
   + derived: refund_state, refunded_amount   (projection, not new truth)

registration_payment_refunds     (NEW fact table — not created in Phase 8.0)
   id, payment_id, registration_id, organization_id, tournament_id
   provider, method                       -- 'gateway' | manual method
   amount, currency
   status: requested | processing | succeeded | failed | cancelled
   reason (required), internal_note
   requested_by, decided_at
   provider_refund_id, provider_status, provider_idempotency_key
   attempt, created_at, updated_at

registration_payment_events      (EXISTING — reused, no shape change)
   event types: refund_requested, refund_succeeded, refund_failed,
                refund_cancelled
```

Derived refund state on a payment (pure function, no new stored truth):

```text
none        -> no refund rows, or all failed/cancelled
pending     -> any requested/processing row
partial     -> sum(succeeded) > 0 and < amount
full        -> sum(succeeded) >= amount
```

This keeps `payment_status` and its state machine **byte-identical** to today,
which is why it survives contact with the existing inbox, reports, analytics and
public status derivations.

### 3.2 Refund lifecycle

```text
                         organizer action (reason required)
  approved payment  ──────────────────────────────────────▶  requested
                                                                 │
                    gateway: driver.refund() accepted            │  manual: organizer
                    ─────────────────────────────────▶ processing│  records an
                                                                 │  out-of-band transfer
       provider webhook / status re-read (authoritative)         │
        ├── REFUND SUCCESS ─────────────▶ succeeded  ◀───────────┘  (organizer confirms)
        ├── REFUND FAILED  ─────────────▶ failed  (retryable, new attempt row)
        └── organizer cancels a requested row ──▶ cancelled
```

`succeeded` is terminal per refund row. The *payment* stays `approved`.

---

## 4. Provider-side findings (Cashfree, sandbox)

- Cashfree exposes `POST /orders/{order_id}/refunds` (create), `GET
  /orders/{order_id}/refunds/{refund_id}` (fetch) and a `REFUND_STATUS_WEBHOOK`
  event. Refund statuses: `SUCCESS`, `PENDING`, `CANCELLED`, `ONHOLD`, `FAILED`.
- Implication: the existing driver shape fits. `refund()` would be added as the
  fourth method, using the same `cashfreeAuthHeaders`, `redactSensitive`,
  `CashfreeError` and timeout machinery already in `driver.ts`. No new HTTP
  layer.
- A **separate** normalizer (`normalizeCashfreeRefundStatus`) is required.
  Refund statuses must NOT be pushed through `normalizeCashfreeStatus`, whose
  fallback (`pending`) is calibrated for *payment* safety.
- Webhook: refund events arrive on the **same** endpoint and the same signature
  scheme. Routing would branch on event type after signature verification,
  before parsing — no second public route, no second secret.
- Idempotency: Cashfree requires a client-supplied `refund_id`. The existing
  deterministic-id helpers (`buildGatewayOrderId`) give the pattern:
  `cm_<paymentId>_r<attempt>`, unique-indexed, so a retried refund cannot
  double-pay.
- Constraint to respect: sandbox refunds settle asynchronously; success must
  never be assumed from the create-call response alone.

---

## 5. Manual (`qr_upi`) refunds

Manual refunds are **recorded, not executed**. The organizer transfers the money
out-of-band and records it; the same refund row and audit events are used, with
`method` set to the manual method and no provider references. This deliberately
avoids a second refund concept, and avoids ever touching the manual proof,
screenshot or verification flow (Handoff §21.6).

---

## 6. Organizer UX (design intent, not built)

- **Where:** the existing Payments inbox (`/tournaments/$slug/payments`), on the
  Approved tab and the review panel — no new top-level surface.
- **Entry point:** a "Refund" action visible only for `approved` payments the
  caller may act on. Reason is mandatory (mirrors reject / request re-upload).
- **Gateway payments:** refunding a Cashfree payment is permitted (it is a
  refund request, not a manual status override), which is distinct from the
  existing, still-absolute prohibition on manually approving/rejecting a gateway
  payment. `allowsManualDecision()` stays exactly as it is.
- **Display:** a refund badge derived from the projection (`Refunded`,
  `Partially refunded`, `Refund pending`, `Refund failed`) beside the unchanged
  payment status. Status remains "Payment verified".
- **Bulk:** out of scope for a first refund release. Refunds are individual,
  reasoned decisions.
- **Timeline:** refund events appear in the existing `PaymentTimeline`.
- **Reporting:** `organizer_payment_report` would gain refund counts and sums in
  the same single aggregate — no client-side counting (ADR-0030 invariant).

---

## 7. Open questions requiring a product decision

1. Are **partial** refunds required in the first release, or full-only?
2. Does a refund change **registration** status (e.g. to cancelled/withdrawn), or
   is withdrawal a separate organizer action? Current architecture says separate;
   confirmation needed.
3. Who may refund — any organizer, or an elevated role only?
4. Is there a refund window (e.g. no refunds after tournament start)?
5. Should participants see refund state on `/status/$token`? (Recommended: yes,
   read-only.)
6. Is a participant-initiated **refund request** in scope, or organizer-initiated
   only? (Recommended: organizer-only first.)
7. Sandbox validation plan: which Cashfree sandbox instruments support refunds
   end-to-end?

---

## 8. Proposed phase breakdown (for approval, not execution)

| Phase | Content | Enables anything? |
| --- | --- | --- |
| 8.1 | Refund contract + pure engine (`src/lib/payment/refund.ts`): refund state model, projection, eligibility rules, wording. Unit tests only. | No |
| 8.2 | Schema: `registration_payment_refunds` + grants + RLS + refund event types + indexes. Additive, reversible, no backfill. | No |
| 8.3 | Cashfree `refund()` driver method + refund status normalizer + refund webhook branch. Sandbox-gated. | Sandbox only |
| 8.4 | Server functions: request refund, sync refund status, record manual refund. Authorization enforced in SQL (security definer, mirroring `organizer_decide_payment`). | No |
| 8.5 | Organizer UI: refund action, badges, timeline entries, report aggregate fields. | Yes (organizer) |
| 8.6 | Participant read-only refund state on `/status/$token`; sandbox E2E validation; documentation + ADR-0034. | Yes |

Each phase must land with production build clean, TypeScript clean, ESLint 0
errors, and the full suite green — same bar as Phases 5–7.7.

---

## 9. Explicit non-goals

- No change to `payment_status` values or the payment state machine.
- No change to the manual UPI/QR participant or organizer flow.
- No Cashfree production enablement; `available: false` stays.
- No change to registration, check-in, pairing or tournament systems.
- No automated/scheduled refunds, no refund-on-cancellation automation.
- No second payment or refund architecture.
