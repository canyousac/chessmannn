
## Phase 3.5 implementation notes

- Verification derivations live in `src/lib/payment/verification.ts` (tabs,
  query normalization, decisions, bulk plans, timeline, audit, proof viewer maths). Transition legality stays in
  `status.ts`; the verification module never decides what is allowed.
- `status.ts` activates `verify`, `reject` and `resubmit` and adds
  `request_reupload` transitions under the `phase_3_5` tag.
- Persistence: `db/migrations/20260803001100_payment_verification.sql` adds
  `internal_notes`, `reupload_requested_at`, the
  `registration_payment_events` audit table, the `organizer_payment_stats`
  RPC and the `organizer_decide_payment` security-definer decision function.
- Screenshots are read by a human alongside the submission timestamp; there is
  no automated extraction (ADR-0033).

## Phase 8.4 implementation notes

- `db/migrations/20260858000000_refund_server_workflow.sql` adds two
  security-invoker functions: `organizer_request_refund` (locks the payment row,
  re-checks eligibility/balance/idempotency, inserts the refund + audit event)
  and `organizer_record_refund_result` (legal transitions only, provider id
  conflict detection, audit event). Neither writes payment or registration status.
- `src/services/payment/refund.server.ts` orchestrates reserve → provider →
  record; the provider is resolved from the registry capability, never imported
  directly. `unknown` provider answers stay `processing` for reconciliation.
- `src/lib/payment/refundWorkflow.ts` holds the pure glue: minor/major unit
  conversion, outcome → status mapping and the stable error vocabulary.
- Endpoints: `requestPaymentRefund` / `listPaymentRefunds` in
  `src/services/payment/refund.functions.ts` (auth middleware; no UI yet).

## Phase 11 — PayU refunds

**Selected API (documented by PayU):** the command-based Refund Transaction API,
`POST https://info.payu.in/merchant/postservice.php?form=2`,
`command=cancel_refund_transaction`. Chosen over the v2 Refund API because it
reuses the same host, form encoding and `sha512(key|command|var1|salt)` hash as
the already-running `verify_payment` integration, and pairs with the documented
`check_action_status` command for reconciliation.

- Request: `var1`=mihpayid (`registration_payments.provider_payment_id`),
  `var2`=refund token, `var3`=amount (rupees, from integer paise), `var5`=callback
  URL (`/api/public/payment/payu-webhook`). Hash: `sha512(key|cancel_refund_transaction|var1|salt)`.
- Test endpoint: `https://test.payu.in/merchant/postservice.php?form=2`. PayU notes
  refund APIs may not execute in test; automated tests use mocked responses only.

**ChessManager behaviour:**
- Token = `CMR` + first 20 hex of sha256(Phase 8.1 idempotency key) — 23 chars,
  deterministic, identical on every retry of the same refund attempt.
- Reuses `organizer_request_refund` (locked row, balance, auth, idempotency) and
  the existing refund states. A queued reply → `processing` with PayU `request_id`
  stored as `provider_refund_id`. Never `succeeded` from the request call alone.
  Timeout/unreadable reply → `unknown` → kept `processing` for reconciliation.
- Callbacks (`action=refund`) arrive on the existing PayU webhook and are routed
  to `payuRefund.server.ts`: matched on key, token, mihpayid, merchantTxnId and
  amount against the existing row; then `check_action_status` decides. Unknown
  callbacks never create rows. Terminal outcome recorded by service-role-only
  `gateway_record_refund_result` (migration `20260885000000`, no new tables).
- Organizer reconcile: `reconcilePaymentRefund` server function.
- Partial refunds are inherited from the existing domain (balance enforced in SQL).
- Payment status is never changed by a refund.
- Safety: requires `PAYU_REFUNDS_ENABLED=true` server-side; otherwise no request
  leaves the server. Logs contain no key, salt, hash or raw payload.
