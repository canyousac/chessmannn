
## Phase 3.5 — Organizer Payment Verification

**Verification workflow.** Organizers work from Tournament → Registration → Payments
(`/tournaments/$slug/payments`). The inbox has four tabs (Pending Verification,
Approved, Rejected, Needs Re-upload) with server-side search (registration number,
player name, phone, UTR), filters (date range) and
sorting (submission time, amount, registration number). Pagination, filtering and
sorting all run in the database; the client never loads full payment history.

**Organizer responsibilities.** Manual verification is authoritative. Every status
change is a human decision: Approve, Reject or Request Re-upload. Rejections and
re-upload requests require a reason. Decisions run through
`organizer_decide_payment`, which mirrors the existing payment state machine
(`src/lib/payment/status.ts`) and writes the audit event (reviewer, timestamp,
decision, note, previous status, new status) in one transaction. No second
workflow exists and nothing is approved automatically.

**Manual proof review.** The review panel shows the payment screenshot (zoom,
rotate, fit width/height, lazy loaded) beside the submitted amount, UTR, payer
note and submission timestamp. There is no automated extraction: an organizer
reads the screenshot and records what they see in organizer-only
`internal_notes` (ADR-0033).

**Bulk actions.** Approve / Reject / Request Re-upload apply only to selections the
state machine already allows (`planBulkDecision`); ineligible rows are reported
rather than half-applied.

**Timeline.** `registration_payment_events` records Submitted, Reviewed, Approved, Rejected and Re-upload Requested, and mirrors decisions into
the existing registration timeline.

## Phase 3.6 — Payment Reporting, Analytics and Scale

**One aggregate, no client-side counting.** Reports and analytics come from a
single `security invoker` SQL function, `organizer_payment_report(_tournament_id,
_days)`. It returns status counts, amounts per status, re-upload count,
turnaround percentiles and a per-day trend
array as one `jsonb` document. Payment rows never reach the browser for
reporting purposes.

**Why this scales.** The payload is fixed-size: four status counts, four
turnaround percentiles and one row per day in the
requested window. Payment volume changes the numbers, never the shape. A
tournament with 10,000 submissions therefore costs the client exactly what one
with 10 costs. Turnaround percentiles use `percentile_cont` in Postgres rather
than sorting durations in JavaScript, for the same reason.

**Pure engines.** `src/lib/payment/reports.ts` and `analytics.ts` are pure
transformations over that aggregate — format, bucket, fill trend gaps,
serialise CSV. They never fetch and never count. This keeps the entire
reporting surface unit-testable without Supabase.

**Read-only.** The reporting path contains no write. It does not decide
payments and does not touch registration status. `organizer_decide_payment`
and the Phase 3.1 state machine remain the only write paths.

**Indexes.** `(tournament_id, status)` for the inbox tab filter and
`(tournament_id, verified_at)`
for the turnaround window. Phase 3.5's `(tournament_id, submitted_at desc)`
already covers default inbox ordering.

**Pagination.** `listPaymentInbox` uses `.range(offset, offset + pageSize - 1)`
with `pageSize` clamped to `VERIFICATION_MAX_PAGE_SIZE`. There is no "load all"
path and no client-side slice of a full result set.

**PII and storage.** The aggregate carries counts, sums and dates only — no
names, emails, phone numbers, proof URLs or transaction references. Proof
images remain in a private bucket reachable only through short-lived signed
URLs generated per view; the reporting path never mints one.

Full rationale: ADR-0030.
