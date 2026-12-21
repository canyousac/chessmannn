# ADR-0030 — Payment Reporting, Analytics and Scale Hardening

- Status: Accepted
- Date: 2026-08-04
- Phase: 3.6 (Payment Hardening & Completion)
- Supersedes: nothing
- Related: ADR-0027 (Registration), ADR-0028 (QR Payment), ADR-0033 (OCR removal)

## Context

Phases 3.1–3.5 delivered payment settings, QR rendering, public proof
submission and the organizer verification inbox. What was
missing was the organizer's answer to "how is collection going?" — and the
evidence that the module holds up at real tournament scale.

Two forces shaped this decision:

1. A large open tournament can reach roughly 10,000 payment submissions. Any
   reporting design that loads payment rows into the browser fails there,
   silently at first and then all at once.
2. Registration (Phase 2.6) already solved this problem with a single SQL
   aggregate feeding both widgets and CSV exports. Payments should not invent
   a second pattern.

## Decision

### 1. One SQL aggregate, no client-side counting

`public.organizer_payment_report(_tournament_id, _days)` returns a single
`jsonb` document containing status counts, amounts per status, re-upload count,
turnaround percentiles and a
per-day trend array. It is `security invoker`, so the existing organizer RLS
policies on `registration_payments` remain the only authorization rule.

The payload is **fixed-size**: 4 status counts, 4 confidence buckets, 4
turnaround values, and one row per day in the requested window. Payment volume
does not change the payload shape. This is the property that makes 10,000
submissions cost the same as 10.

Turnaround percentiles use `percentile_cont` in Postgres rather than sorting
durations in JavaScript, for the same reason.

### 2. Pure engines transform, they do not aggregate

`src/lib/payment/reports.ts` and `analytics.ts` are pure functions over the
aggregate. They format, bucket, fill trend gaps and serialise CSV. They never
fetch and never count rows. This keeps the whole reporting surface unit
testable without Supabase, and it is enforced by `tests/payment/reports.test.ts`
and `tests/payment/scale.test.ts`.

### 3. Reports are read-only and change nothing

The reporting path never writes. It does not decide payments, does not touch
`registration_payments.status`, and does not touch registration status. The
Phase 3.1 payment state machine (`src/lib/payment/status.ts`) and
`organizer_decide_payment` remain the only write paths.

### 4. Registration enrolment stays out of the payment module

Approving a payment records a fact about money. It does not enrol a player.
This was questioned during Phase 3.6 planning and deliberately left unchanged:
folding registration transitions into `organizer_decide_payment` would give
the payment module a second, competing authority over enrolment state, which
ADR-0027 assigns solely to the registration machine. Gated enrolment, if
wanted, belongs in a registration-phase ADR, not here.

### 5. Indexes match the queries actually issued

Phase 3.6 adds `(tournament_id, status)` and
`(tournament_id, verified_at)` to `registration_payments`. These cover the
inbox tab filter and the turnaround window respectively.
Phase 3.5's `(tournament_id, submitted_at desc)` already covers the default
inbox ordering.

### 6. The inbox pages on the server

`listPaymentInbox` uses `.range(offset, offset + pageSize - 1)` with
`pageSize` clamped to `VERIFICATION_MAX_PAGE_SIZE`. There is no "load all"
path and no client-side slice of a full result set.

## Consequences

**Positive**

- Reporting cost is bounded by the report shape, not the payment count.
- Reports and analytics cannot corrupt payment or registration state, because
  they contain no write path.
- The pattern matches Registration, so there is one reporting idiom to learn.

**Negative**

- Adding a metric means editing SQL and TypeScript together. This is the
  deliberate cost of not shipping raw rows to the browser.
- The trend window is capped (7/30/90 days). Longer historical analysis would
  need a separate rollup, not a bigger `_days`.

## Security notes

- No PII in the aggregate. It carries counts, sums and dates only — no names,
  no emails, no phone numbers, no proof URLs, no transaction references.
- Proof images remain in a private bucket, reachable only through short-lived
  signed URLs generated per view. The reporting path never produces one.
- `security invoker` means an organizer who cannot read a tournament's
  payments cannot report on them either. There is no privileged client in this
  path.
- `_days` is validated by Zod before reaching SQL and interpolated as a bound
  parameter, never as string-concatenated SQL.

## Accessibility notes

Every report table is a real `<table>` with `scope="col"` headers and an
`sr-only` `<caption>`. The trend bar chart is decorative (`aria-hidden`) and is
always accompanied by the same data as a table, so no information exists only
in visual form. Controls meet the 44px minimum target height.
