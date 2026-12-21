// Phase 8.4 — pure glue between the refund domain (./refund.ts), the provider
// contract (./refundProvider.ts) and the server workflow
// (src/services/payment/refund.server.ts).
//
// Pure TypeScript: no Supabase, no HTTP, no provider import. Everything here is
// a total function over values, so the server workflow contains orchestration
// only and every rule below is testable without a database.

import type { ProviderRefundErrorCode, ProviderRefundOutcome } from "./refundProvider";
import type { RefundStatus } from "./refund";

/* -------------------------------------------------------------------------- */
/* Money at the persistence boundary                                           */
/* -------------------------------------------------------------------------- */
//
// The domain works in integer minor units (paise); the database stores
// numeric(10,2) rupees, exactly like registration_payments.amount. These two
// helpers are the ONLY conversion points. No float arithmetic survives them.

export function toMinorUnits(amount: string | number | null | undefined): number {
  if (amount === null || amount === undefined) return 0;
  const numeric = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(numeric)) return 0;
  return Math.round(numeric * 100);
}

export function toMajorUnits(minor: number): number {
  if (!Number.isFinite(minor)) return 0;
  return Math.round(minor) / 100;
}

/* -------------------------------------------------------------------------- */
/* Provider outcome → refund status                                            */
/* -------------------------------------------------------------------------- */

/**
 * The single mapping from a normalized provider answer to a persisted refund
 * status.
 *
 * `unknown` deliberately maps to `processing`: the request may have reached the
 * provider, so the money stays reserved and the attempt stays in flight until
 * it is reconciled. Recording it as `failed` would release the amount and
 * invite a second, duplicate refund.
 */
export function refundStatusForProviderOutcome(
  outcome: ProviderRefundOutcome,
): Exclude<RefundStatus, "requested"> {
  switch (outcome) {
    case "succeeded":
      return "succeeded";
    case "failed":
      return "failed";
    case "processing":
    case "unknown":
    default:
      return "processing";
  }
}

/** True when the workflow must stop and wait for reconciliation. */
export function requiresReconciliation(outcome: ProviderRefundOutcome): boolean {
  return outcome === "unknown";
}

/* -------------------------------------------------------------------------- */
/* Workflow error vocabulary                                                   */
/* -------------------------------------------------------------------------- */
//
// Stable, machine-readable codes raised by the SQL functions in
// db/migrations/20260858000000_refund_server_workflow.sql, plus the codes the
// TypeScript layer can raise on its own. The UI never parses a provider string
// or a Postgres message: it reads one of these.

export const REFUND_WORKFLOW_ERROR_CODES = [
  "REFUND_UNAUTHENTICATED",
  "REFUND_NOT_AUTHORIZED",
  "PAYMENT_NOT_FOUND",
  "PAYMENT_NOT_APPROVED",
  "PAYMENT_NOT_REFUNDABLE",
  "REFUND_MANUAL_PAYMENT",
  "REFUND_INVALID_AMOUNT",
  "REFUND_CURRENCY_MISMATCH",
  "REFUND_REASON_REQUIRED",
  "REFUND_AMOUNT_EXCEEDS_REMAINING",
  "REFUND_ALREADY_PROCESSING",
  "REFUND_IDEMPOTENCY_CONFLICT",
  "REFUND_NOT_FOUND",
  "REFUND_TRANSITION_INVALID",
  "REFUND_PROVIDER_ID_CONFLICT",
  "REFUND_PROVIDER_UNSUPPORTED",
  "REFUND_PROVIDER_UNAVAILABLE",
  "REFUND_MISSING_PROVIDER_REFERENCE",
  "REFUND_FAILED",
  "REFUND_UNKNOWN_ERROR",
] as const;

export type RefundWorkflowErrorCode = (typeof REFUND_WORKFLOW_ERROR_CODES)[number];

export const REFUND_WORKFLOW_ERROR_MESSAGES: Readonly<Record<RefundWorkflowErrorCode, string>> =
  Object.freeze({
    REFUND_UNAUTHENTICATED: "Sign in to refund a payment.",
    REFUND_NOT_AUTHORIZED: "You do not have permission to refund this payment.",
    PAYMENT_NOT_FOUND: "This payment is no longer available.",
    PAYMENT_NOT_APPROVED: "Only a verified payment can be refunded.",
    PAYMENT_NOT_REFUNDABLE: "This payment has no refundable amount left.",
    REFUND_MANUAL_PAYMENT:
      "This payment was collected manually and cannot be refunded through the payment provider.",
    REFUND_INVALID_AMOUNT: "Enter a refund amount greater than zero.",
    REFUND_CURRENCY_MISMATCH: "The refund currency must match the payment currency.",
    REFUND_REASON_REQUIRED: "A reason is required to refund a payment.",
    REFUND_AMOUNT_EXCEEDS_REMAINING:
      "The refund amount is more than the remaining refundable amount.",
    REFUND_ALREADY_PROCESSING:
      "A refund on this payment is still in progress. Wait for the provider to confirm it before trying again.",
    REFUND_IDEMPOTENCY_CONFLICT: "This refund reference was already used with different details.",
    REFUND_NOT_FOUND: "This refund is no longer available.",
    REFUND_TRANSITION_INVALID: "That refund state change is not allowed.",
    REFUND_PROVIDER_ID_CONFLICT: "The provider returned a refund reference that already exists.",
    REFUND_PROVIDER_UNSUPPORTED: "This payment provider cannot execute refunds.",
    REFUND_PROVIDER_UNAVAILABLE:
      "The payment provider is unavailable right now. The refund is still recorded and will be reconciled.",
    REFUND_MISSING_PROVIDER_REFERENCE:
      "This payment has no provider reference, so it cannot be refunded automatically.",
    REFUND_FAILED: "The payment provider refused this refund.",
    REFUND_UNKNOWN_ERROR: "The refund could not be completed.",
  });

export function isRefundWorkflowErrorCode(value: unknown): value is RefundWorkflowErrorCode {
  return (
    typeof value === "string" && (REFUND_WORKFLOW_ERROR_CODES as readonly string[]).includes(value)
  );
}

/**
 * Extract a stable code from a raw database/postgrest error message. Postgres
 * prefixes plpgsql exceptions, so a substring match is intentional; unmatched
 * messages are normalized rather than leaked.
 */
export function refundWorkflowErrorFrom(message: string | null | undefined): {
  code: RefundWorkflowErrorCode;
  message: string;
} {
  const text = message ?? "";
  for (const code of REFUND_WORKFLOW_ERROR_CODES) {
    if (text.includes(code)) return { code, message: REFUND_WORKFLOW_ERROR_MESSAGES[code] };
  }
  return {
    code: "REFUND_UNKNOWN_ERROR",
    message: REFUND_WORKFLOW_ERROR_MESSAGES.REFUND_UNKNOWN_ERROR,
  };
}

/** Map a normalized provider error onto the workflow vocabulary. */
export function refundWorkflowCodeForProviderError(
  code: ProviderRefundErrorCode,
): RefundWorkflowErrorCode {
  switch (code) {
    case "invalid_request":
      return "REFUND_INVALID_AMOUNT";
    case "authentication_error":
      return "REFUND_PROVIDER_UNAVAILABLE";
    case "not_refundable":
      return "PAYMENT_NOT_REFUNDABLE";
    case "amount_mismatch":
      return "REFUND_AMOUNT_EXCEEDS_REMAINING";
    case "duplicate_refund":
      return "REFUND_IDEMPOTENCY_CONFLICT";
    case "provider_unavailable":
      return "REFUND_PROVIDER_UNAVAILABLE";
    case "unknown_error":
    default:
      return "REFUND_UNKNOWN_ERROR";
  }
}
