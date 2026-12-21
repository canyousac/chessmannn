# Payment Architecture (Phase 3.1 foundation)

> **Superseded in part.** This document describes the Phase 3.1 foundation only.
> Organizer verification, the payment decision path
> (`organizer_decide_payment`), bulk decisions, the audit timeline and the
> reporting aggregate shipped in Phases 3.5 / 3.6 and are documented in
> [`docs/PAYMENT_ARCHITECTURE.md`](../PAYMENT_ARCHITECTURE.md) (ADR-0030,
> ADR-0032, ADR-0033). Where the two disagree, the Phase 3.5 / 3.6 document is
> authoritative: `verify` / `reject` / `resubmit` are reachable today, and the
> OCR subsystem was removed.

Status: implemented — Phase 3.1 foundation
Applies to: QR (UPI) manual payments
Related: ADR-0028, ADR-0027 (Registration), `docs/registration/REGISTRATION_MODULE.md`

## 1. Scope

Phase 3.1 delivers the payment **foundation** only:

- a provider architecture with QR/UPI as the single active provider;
- organization-level payment methods and per-tournament payment settings;
- a payment step inside the existing public registration flow;
- manual proof submission (screenshot + optional UTR/notes).

Explicitly **out of scope** in Phase 3: payment gateways, refunds,
settlements, invoices, and automatic verification. Organizer-side verification
UI is Phase 3.2.

## 2. Layering

```text
src/lib/payment/          pure engine   — no React, no Supabase
src/services/payment/     service layer — server functions, Zod, repo helpers
src/components/registration/public/PaymentStep.tsx   presentation
db/migrations/2026080300080x..001000                 additive schema
```

The engine is the single source of truth for provider capabilities, the payment
state machine, requirement resolution, settings validation and proof rules. The
service layer and SQL both re-check the engine's rules; the browser is never
trusted.

## 3. Engine modules

| Module | Responsibility |
| --- | --- |
| `types.ts` | `PaymentProviderId`, `PaymentStatus`, config shapes, `PaymentConfigError` |
| `providers.ts` | capability registry; `qr_upi` active, the rest reserved |
| `status.ts` | payment state machine, `initialPaymentStatus`, transition evaluation |
| `settings.ts` | organization/tournament settings validation, UPI + amount formatting |
| `requirement.ts` | `resolvePaymentRequirement` — required? ready? how much? |
| `proof.ts` | screenshot type/size rules, UTR normalisation, storage path builder |

### Payment status machine

```text
submitted ──proof_uploaded──▶ pending_verification ──verify──▶ approved (terminal)
                                      │  ▲                └──reject──▶ rejected
                                      └──proof_replaced──┘        └──resubmit──▶ pending_verification
```

`verify` / `reject` / `resubmit` are declared but marked `reserved`: legal in the
machine, not reachable from the Phase 3.1 UI (`isReachableNow`). This mirrors the
registration machine's phase tagging (ADR-0027 §5).

Payment status is a **fact about money**. Registration status remains the
authority on enrollment; nothing in `src/lib/payment/` mutates the registration
machine.

### Requirement resolution

`resolvePaymentRequirement({ settings, method })` returns three distinct outcomes:

1. **not required** — no settings, entry fee `0`, or no provider configured;
2. **required but not ready** — a fee exists but the organizer's configuration is
   missing, inactive, mismatched or incomplete. The UI tells the registrant to
   contact the organizer instead of pretending the flow is complete;
3. **required and ready** — the payment step collects money.

## 4. Data model (additive only)

| Migration | Adds |
| --- | --- |
| `20260803000800_payment_foundation.sql` | `payment_provider`, `payment_status`, `payment_verification_mode` enums; `organization_payment_methods`; public `payment-qr` bucket |
| `20260803000900_tournament_payment_settings.sql` | `tournament_payment_settings` (entry fee, currency, provider, instructions) |
| `20260803001000_registration_payments.sql` | `registration_payments`; private `payment-proofs` bucket + policies; `public_payment_context`, `public_submit_payment_proof` |

No Phase 2 table, column, policy or function is modified destructively. Every
new public-schema table ships `GRANT`s, RLS and organization-scoped policies in
the same migration, and every migration carries a commented `-- Down:` block, per
ADR-0006.

`registration_payments.registration_id` is `unique`: one payment attempt row per
registration, replaced in place when the registrant re-uploads.

## 5. Anonymous access

Registrants are anonymous, and `anon` cannot read `public.registrations`. Both
public entry points are therefore `SECURITY DEFINER` RPCs keyed by the
registration's own unguessable `public_token`:

- `public_payment_context(_registration_token)` — returns a non-PII projection:
  reference, requirement, organizer instructions, existing attempt, and the
  storage prefix the caller may write into;
- `public_submit_payment_proof(_registration_token, _screenshot_path, _utr, _notes)`
  — re-resolves the amount server-side, validates that the screenshot path lives
  under `<organization_id>/<registration_public_token>/`, upserts the payment row
  and appends a `registration_events` audit row.

Proof uploads land in the **private** `payment-proofs` bucket. The storage
policy calls `payment_proof_path_allowed(name)`, a `SECURITY DEFINER` helper, so
a registrant can only write inside their own registration's folder and cannot
read anyone else's proof. Organizer QR images live in the public `payment-qr`
bucket.

## 6. Registration integration

The Registration module is **not** redesigned. Phase 3 extends it:

```text
Tournament → Registration → Review → [Payment] → Confirmation
```

- `public_submit_registration` is unchanged; its receipt already returned
  `public_token`, which the client now surfaces as `receipt.registrationToken`.
- After a successful submission the route moves to `Payment` and asks the server
  whether anything is owed. When the requirement resolves to *not required*, the
  step renders a single "Continue" and the progress indicator omits Payment
  entirely — the Phase 2 flow is preserved byte-for-byte for free tournaments.
- `registration_forms.approval_mode = 'on_payment'` and the reserved
  `payment_pending` registration status are the hooks Phase 3.2 will use to gate
  approval on a verified payment. Phase 3.1 records the payment fact only.

## 7. Service layer

| File | Purpose |
| --- | --- |
| `payment.types.ts` | DB row mirrors plus the public non-PII projections |
| `payment.schema.ts` | Zod validators for every server-function input |
| `payment.repo.ts` | column lists and load helpers |
| `organizationPayment.functions.ts` | auth-guarded organizer settings writes |
| `publicPayment.functions.ts` | anonymous context read + proof submission |
| `publicPayment.queries.ts` | TanStack Query options for the payment step |

Organizer writes run through `requireSupabaseAuth` and are organization-scoped;
public reads use an anonymous publishable-key client so RLS still applies.

## 8. UI

`PaymentStep.tsx` renders the amount due, the organizer's QR image (public
bucket URL) with UPI ID fallback, the reference number, organizer instructions,
a screenshot picker with client-side preview and engine-backed type/size
validation, and optional UPI/notes fields. It uploads to the private bucket and
then calls the server function with the resulting path. "I'll pay later" moves to
Confirmation without recording a payment. `ConfirmationPanel` shows a payment
summary when one was recorded.

## 9. Testing

`tests/payment/engine.test.ts` covers the provider registry, the status machine
(including that Phase 3.2 transitions are legal but unreachable), requirement
resolution across all three outcomes, settings validation and proof validation.

## 10. Reserved extension points

- additional providers (`bank_transfer`, `razorpay`, `stripe`, `cash`) are
  already registered and marked unavailable; enabling one is a registry flag plus
  a capability review, not a redesign;
- `payment_verification_mode` is stored per tournament so `auto` can be honoured
  for later payment phases;
- `approval_mode = 'on_payment'` becomes authoritative in Phase 3.2.
