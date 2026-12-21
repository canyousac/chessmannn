# ADR-0033 — Remove the OCR subsystem

- Status: Accepted
- Date: 2026-08-10
- Supersedes: ADR-0029 (OCR Architecture), the OCR trigger half of ADR-0032
- Related: ADR-0028 (QR Payment), ADR-0030 (Payment reporting and scale)

## Context

Phases 3.3–3.4 built a payment-screenshot OCR subsystem (provider registry, job
state machine, result/validation/report models, extractors and a text parser),
and ADR-0032 wired it to run automatically after every public proof upload.

In practice it never became the source of truth. Manual organizer review was
always authoritative, extraction output was advisory, and the subsystem carried
real cost: extra columns and enums, an extra RPC, an extra reporting aggregate,
confidence bands and correction merging in the domain layer, an extra panel and
two extra filters in the organizer inbox, plus its own docs and tests.

## Decision

Remove OCR from the product entirely. This is a product simplification, not a
temporary disable: there is no feature flag and no dormant code path.

Removed:

- `src/lib/ocr/**` (registry, pipeline, state machine, result, validation,
  report, extractors, parser) and `tests/ocr/**`.
- `src/services/payment/paymentOcr.{run,mapper,functions}.ts` and the automatic
  trigger inside `submitPublicPaymentProof`.
- Confidence bands, correction merging and verification summaries from
  `src/lib/payment/verification.ts`; confidence buckets and OCR status counts
  from `reports.ts`; the `ocr_confidence` widget from `analytics.ts`.
- `OcrPanel` and `ConfidenceBadge`, the OCR column in the inbox table, and the
  payment-app and confidence filters.
- Database: `ocr_status`, `ocr_payload`, `ocr_report`, `ocr_corrections`,
  `ocr_confidence`, `ocr_payment_app`, `ocr_amount`, `ocr_utr`, the
  `payment_ocr_status` enum, `public_record_payment_ocr`, the OCR indexes and
  the `'ocr'` value of `registration_source`
  (`db/migrations/20260810000000_remove_ocr_subsystem.sql`).

Kept unchanged:

- The payment screenshot upload workflow: validation rules, private
  `payment-proofs` bucket, signed URLs, `screenshot_path` and
  `screenshot_uploaded_at`.
- The payment state machine and `organizer_decide_payment` as the only write
  path for decisions.

## Consequences

- Organizers review each screenshot by hand next to its submission timestamp,
  and record what they see in organizer-only `internal_notes`.
- `savePaymentReview` now writes internal notes only; corrections no longer
  exist as a concept.
- `organizer_payment_report` returns a smaller payload; the reports panel drops
  the confidence distribution section and the mean-OCR column, and analytics
  drops from seven widgets to six.
- Reintroducing automated extraction later means a new ADR and a new design; no
  scaffolding is retained for it.
