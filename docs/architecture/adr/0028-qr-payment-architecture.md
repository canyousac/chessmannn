# ADR-0028: QR Payment Architecture

- Status: Accepted
- Date: 2026-08-03
- Phase: 3.1 — QR Payment Foundation
- Supersedes: none
- Related: ADR-0005 (RLS strategy), ADR-0006 (migration ordering), ADR-0007
  (insert ownership guards), ADR-0027 (Registration module)

## Context

Phase 2 delivered Registration as an intake layer with two reserved payment
hooks: the `payment_pending` registration status and the
`registration_forms.approval_mode = 'on_payment'` value. Organizers in the
target market collect entry fees by UPI QR code and reconcile them by hand from
a screenshot.

Phase 3 must add payments without redesigning Registration, and without
committing the system to a gateway integration before it is
justified.

## Decision

### 1. A provider architecture, with exactly one provider enabled

Payments are modelled as providers in a capability registry
(`src/lib/payment/providers.ts`). `qr_upi` is available; `bank_transfer`,
`razorpay`, `stripe` and `cash` are registered and explicitly unavailable.
Callers ask the registry for capabilities (`requiresProofUpload`,
`requiresQrImage`, `supportsUtr`, `supportsUpiId`) rather than branching on the
provider id, so enabling a provider later is a flag plus a capability review.

### 2. Payment status is separate from registration status

A new `payment_status` enum (`submitted`, `pending_verification`, `approved`,
`rejected`) records a fact about money. Registration status remains the single
authority on enrollment. Phase 3.1 does not couple the two; Phase 3.2 will use
the reserved `payment_pending` status and `on_payment` approval mode to gate
approval on a verified payment.

Transitions that belong to Phase 3.2 (`verify`, `reject`, `resubmit`) are
declared in the machine but tagged `reserved`, matching ADR-0027 §5. This keeps
the terminal-state and legality rules in one place rather than discovering them
during the verification phase.

### 3. Requirement resolution is a three-state answer

`resolvePaymentRequirement` returns *not required*, *required but not ready*, or
*required and ready*. The middle state exists because a paid tournament with an
incomplete organizer configuration must not silently behave like a free one, and
must not strand the registrant either: the registration is already saved and the
UI directs the registrant to the organizer.

### 4. Configuration is split organization / tournament

Payment credentials (UPI ID, account holder, QR image, instructions) belong to
the organization and are reused across events
(`organization_payment_methods`). Commercial terms (entry fee, currency,
provider, verification mode, extra instructions) belong to the tournament
(`tournament_payment_settings`). This avoids re-entering credentials per
tournament while keeping fees per event.

### 5. Anonymous access goes through SECURITY DEFINER RPCs

`anon` cannot read `public.registrations` (ADR-0027 §7), so the payment step
uses two `SECURITY DEFINER` functions keyed by the registration's own
unguessable `public_token`: `public_payment_context` returns a non-PII
projection, and `public_submit_payment_proof` re-resolves the amount, validates
the storage path, upserts the payment and writes the audit event. The client is
never trusted with the amount or with which registration it is paying for.

### 6. Proofs live in a private bucket, gated by a path helper

Screenshots go to a private `payment-proofs` bucket under
`<organization_id>/<registration_public_token>/`. A `SECURITY DEFINER` helper
(`payment_proof_path_allowed`) backs the storage policy, because an RLS
expression running as `anon` cannot join `registrations`. Organizer QR images go
to a public `payment-qr` bucket — they are meant to be scanned.

### 7. Payment extends the registration flow; it does not replace a step

The public flow becomes Tournament → Registration → Review → **Payment** →
Confirmation. The payment step is entered *after* a successful submission, so a
payment failure can never lose a registration, and it is skipped entirely (and
omitted from the progress indicator) when no payment is due.

### 8. Manual only in Phase 3

No gateway and no automatic verification. `payment_verification_mode` is stored
so later phases have somewhere to
put their results.

## Consequences

Positive:

- Registration is untouched; every migration is additive with a documented down
  block.
- Adding a provider, or organizer verification, does not require reopening these
  decisions.
- The amount owed is always server-resolved and auditable.

Negative / accepted:

- Verification is manual in Phase 3.1, so organizers carry the reconciliation
  work until Phase 3.2 ships the verification UI.
- A registration can sit with an unpaid or unverified payment; `approval_mode`
  is not yet authoritative.
- Duplicate proof uploads overwrite the single payment row per registration
  rather than keeping an attempt history; the audit trail lives in
  `registration_events`.


## Phase 3.2 implementation notes — Public QR Payment Experience

- The public experience adds **no** new provider, RPC, table or state. It reads
  `PublicPaymentContext` and writes through `submitPublicPaymentProof` exactly as
  Phase 3.1 defined them.
- All new domain logic is pure and lives in `src/lib/payment/public.ts`, keeping
  the React layer presentation-only: UPI deep link, plain-text copy payloads, QR
  zoom clamping, confirmation copy and the proof rate limit.
- QR download is intentionally disabled (no download control, drag and context
  menu suppressed). This is a UX decision, not a security control — the QR image
  bucket remains public because UPI QRs are public payee data.
- Proof uploads are validated three times: engine rules in the browser
  (`validatePaymentProofFile`), a decode check for corrupt images, and the engine
  again inside the server function (`validatePaymentProof` + upload-prefix check)
  before the RPC runs.
- Rate limiting is a sliding window (5 submissions / 5 minutes) evaluated by the
  same pure function on both sides. The server map is per-worker and therefore
  best effort; a durable limit is deferred until the platform provides a
  rate-limiting primitive.
- Confirmation always reports *Pending verification* for a submitted payment;
  approval and rejection copy exists but is only reachable once organizer
  verification ships.
