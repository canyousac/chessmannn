// Phase 8.5 — presentation helpers for the organizer refund UI.
//
// Pure TypeScript: no React, no Supabase, no HTTP, no provider import. Nothing
// here re-implements a refund rule. Eligibility, the refundable balance and the
// error vocabulary stay in ./refund.ts and ./refundWorkflow.ts; this module only
// turns those values into strings the organizer can read, and turns a typed
// amount into integer minor units the server can re-validate.

import {
  REFUND_CATEGORY_LABELS,
  evaluateRefundRequest,
  isProviderRefundablePayment,
  isManualPayment,
  summarizeRefunds,
  type RefundCategory,
  type RefundStatus,
  type RefundSummary,
  type RefundablePaymentFacts,
} from "./refund";
import { toMajorUnits } from "./refundWorkflow";

/* -------------------------------------------------------------------------- */
/* Money display and input parsing (integer minor units only)                  */
/* -------------------------------------------------------------------------- */

/**
 * Display a minor-unit amount with both decimals, so a partial refund never
 * looks like a rounded number. `formatPaymentAmount` drops the decimals for
 * whole rupees, which is right for a fee and wrong for a refund receipt.
 */
export function formatRefundAmount(minor: number, currency: string): string {
  const fixed = toMajorUnits(minor).toFixed(2);
  return currency.trim().toUpperCase() === "INR"
    ? `₹${fixed}`
    : `${currency.trim().toUpperCase()} ${fixed}`;
}

/** The value shown in the amount input for a minor-unit amount. */
export function refundAmountInputValue(minor: number): string {
  return toMajorUnits(minor).toFixed(2);
}

export type RefundAmountParseCode = "EMPTY" | "NOT_A_NUMBER" | "TOO_PRECISE" | "NOT_POSITIVE";

export type RefundAmountParseResult =
  { ok: true; minor: number } | { ok: false; code: RefundAmountParseCode; message: string };

export const REFUND_AMOUNT_PARSE_MESSAGES: Readonly<Record<RefundAmountParseCode, string>> =
  Object.freeze({
    EMPTY: "Enter a refund amount.",
    NOT_A_NUMBER: "Enter the refund amount as a number, for example 500.00.",
    TOO_PRECISE: "A refund amount cannot be smaller than one paisa.",
    NOT_POSITIVE: "Enter a refund amount greater than zero.",
  });

function parseFailure(code: RefundAmountParseCode): RefundAmountParseResult {
  return { ok: false, code, message: REFUND_AMOUNT_PARSE_MESSAGES[code] };
}

/**
 * Parse a typed major-unit amount into integer minor units by string surgery,
 * never through float arithmetic: "500.05" becomes 50005 exactly.
 */
export function parseRefundAmountInput(input: string): RefundAmountParseResult {
  const text = input.trim().replace(/^₹\s*/, "").replace(/,/g, "");
  if (text === "") return parseFailure("EMPTY");
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return parseFailure("NOT_A_NUMBER");
  const whole = match[1] ?? "0";
  const fraction = match[2] ?? "";
  if (fraction.length > 2) return parseFailure("TOO_PRECISE");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0") || "0");
  if (!Number.isSafeInteger(minor)) return parseFailure("NOT_A_NUMBER");
  if (minor <= 0) return parseFailure("NOT_POSITIVE");
  return { ok: true, minor };
}

/* -------------------------------------------------------------------------- */
/* Amount validation (delegated to the domain)                                 */
/* -------------------------------------------------------------------------- */

export type RefundAmountValidation = { ok: true; minor: number } | { ok: false; message: string };

/**
 * Client-side pre-flight only. The server re-validates the same amount inside a
 * locked transaction, so this exists to stop an obviously impossible submit, not
 * to decide anything.
 */
export function validateRefundAmountInput(
  input: string,
  payment: RefundablePaymentFacts,
  refunds: readonly { amount: number; status: RefundStatus }[] = [],
): RefundAmountValidation {
  const parsed = parseRefundAmountInput(input);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const decision = evaluateRefundRequest({
    payment,
    refunds,
    amount: parsed.minor,
    currency: payment.currency,
  });
  if (!decision.allowed) return { ok: false, message: decision.message };
  return { ok: true, minor: parsed.minor };
}

/* -------------------------------------------------------------------------- */
/* Labels                                                                      */
/* -------------------------------------------------------------------------- */

/** Organizer-facing wording for a refund summary category. */
export const ORGANIZER_REFUND_CATEGORY_LABELS: Readonly<Record<RefundCategory, string>> =
  Object.freeze({
    none: "No refunds",
    pending: REFUND_CATEGORY_LABELS.pending,
    partial: REFUND_CATEGORY_LABELS.partial,
    full: "Fully refunded",
  });

export function organizerRefundCategoryLabel(category: RefundCategory): string {
  return ORGANIZER_REFUND_CATEGORY_LABELS[category];
}

/** Organizer-facing wording for one refund attempt. */
export const ORGANIZER_REFUND_STATUS_LABELS: Readonly<Record<RefundStatus, string>> = Object.freeze(
  {
    requested: "Requested",
    processing: "Processing",
    succeeded: "Succeeded",
    failed: "Failed",
    cancelled: "Cancelled",
  },
);

export function organizerRefundStatusLabel(status: RefundStatus): string {
  return ORGANIZER_REFUND_STATUS_LABELS[status];
}

/** Human-readable label for the `refund_*` audit events in the payment timeline. */
const REFUND_TIMELINE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  refund_requested: "Refund requested",
  refund_processing: "Refund processing",
  refund_succeeded: "Refund completed",
  refund_failed: "Refund failed",
  refund_cancelled: "Refund cancelled",
});

export function refundTimelineLabel(eventType: string): string | null {
  return REFUND_TIMELINE_LABELS[eventType] ?? null;
}

/* -------------------------------------------------------------------------- */
/* Eligibility for the button (a mirror of the domain, never a second rule)     */
/* -------------------------------------------------------------------------- */

export type RefundActionState =
  | "available"
  | "not_authorized"
  | "not_approved"
  | "manual_payment"
  | "provider_unsupported"
  | "in_flight"
  | "fully_refunded";

export const REFUND_ACTION_MESSAGES: Readonly<Record<RefundActionState, string>> = Object.freeze({
  available: "",
  not_authorized: "Only an organization owner or admin can refund a payment.",
  not_approved: "Only a verified payment can be refunded.",
  manual_payment:
    "This payment was collected manually, so the refund is arranged outside the system.",
  provider_unsupported: "This payment provider cannot execute refunds.",
  in_flight:
    "A refund on this payment is still in progress. Wait for the provider to confirm it before requesting another.",
  fully_refunded: "This payment has no refundable amount left.",
});

export interface RefundActionView {
  state: RefundActionState;
  canRefund: boolean;
  /** Empty string when the action is available. */
  message: string;
  summary: RefundSummary;
}

/**
 * Decide whether the "Refund payment" button may be offered, using the domain
 * summary as the only source of amounts. `authorized` reflects the caller's
 * organization role; the server re-checks it, so this is UX, not security.
 */
export function refundActionView(
  payment: RefundablePaymentFacts,
  refunds: readonly { amount: number; status: RefundStatus }[] = [],
  options: { authorized: boolean },
): RefundActionView {
  const summary = summarizeRefunds(payment, refunds);
  const state: RefundActionState = !options.authorized
    ? "not_authorized"
    : payment.status !== "approved"
      ? "not_approved"
      : isManualPayment(payment)
        ? "manual_payment"
        : !isProviderRefundablePayment(payment)
          ? "provider_unsupported"
          : summary.inFlightRefundAmount > 0
            ? "in_flight"
            : summary.remainingRefundableAmount <= 0
              ? "fully_refunded"
              : "available";
  return {
    state,
    canRefund: state === "available",
    message: REFUND_ACTION_MESSAGES[state],
    summary,
  };
}
