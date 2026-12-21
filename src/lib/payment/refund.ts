// Phase 8.1 — the pure refund domain model (Phase 8.0 discovery, §3).
//
// Pure TypeScript: no React, no Supabase, no HTTP, no Cashfree. This module is
// the single authority on what a refund *is*, when one may be requested, how
// much is still refundable and how a refund row may move between states.
//
// Three invariants carried over from the discovery document:
//
//  1. A refund is a *sibling fact* to a payment, never a payment status. The
//     payment state machine in ./status.ts is untouched: a refunded payment
//     stays `approved`, because the money genuinely was collected.
//  2. A refund never changes registration status. Withdrawal / cancellation
//     stays a separate, explicit organizer decision (see
//     `registrationStatusAfterRefund` at the bottom of this file).
//  3. Manual (`qr_upi` / `upi_qr`) payments are *recorded*, never *executed*,
//     as refunds. Nothing here can classify a manual payment as
//     Cashfree-refundable.
//
// Money is handled exclusively in integer minor units (paise). No float
// arithmetic appears in this module.

import type { PaymentMethod, PaymentProviderId, PaymentStatus } from "./types";
import type { RegistrationStatus } from "../registration/status";

/* -------------------------------------------------------------------------- */
/* Refund status machine                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Lifecycle of a single refund attempt.
 *
 *   requested  — organizer asked for the refund; nothing left the system yet
 *   processing — provider accepted the request (or a manual transfer started)
 *   succeeded  — money is back with the payer (provider is authoritative)
 *   failed     — the attempt is dead; a retry is a NEW attempt row
 *   cancelled  — the organizer withdrew a request that never left the system
 */
export type RefundStatus = "requested" | "processing" | "succeeded" | "failed" | "cancelled";

export const REFUND_STATUSES: readonly RefundStatus[] = Object.freeze([
  "requested",
  "processing",
  "succeeded",
  "failed",
  "cancelled",
]);

/** No further transition is legal from these. A retry is a new refund row. */
export const TERMINAL_REFUND_STATUSES: readonly RefundStatus[] = Object.freeze([
  "succeeded",
  "failed",
  "cancelled",
]);

/** Statuses that still hold money in limbo, so they reserve refundable amount. */
export const IN_FLIGHT_REFUND_STATUSES: readonly RefundStatus[] = Object.freeze([
  "requested",
  "processing",
]);

export const REFUND_STATUS_LABELS: Readonly<Record<RefundStatus, string>> = Object.freeze({
  requested: "Refund requested",
  processing: "Refund processing",
  succeeded: "Refunded",
  failed: "Refund failed",
  cancelled: "Refund cancelled",
});

export type RefundTransitionReason =
  "provider_accepted" | "provider_succeeded" | "provider_failed" | "cancel";

export interface RefundTransition {
  from: RefundStatus;
  to: RefundStatus;
  reason: RefundTransitionReason;
  description: string;
  /** Who is allowed to write this transition once persistence exists. */
  actor: "organizer" | "provider";
}

const REFUND_TRANSITIONS: readonly RefundTransition[] = Object.freeze([
  {
    from: "requested",
    to: "processing",
    reason: "provider_accepted",
    description: "The provider accepted the refund request",
    actor: "provider",
  },
  {
    from: "requested",
    to: "cancelled",
    reason: "cancel",
    description: "The organizer cancelled the refund before it left the system",
    actor: "organizer",
  },
  {
    from: "processing",
    to: "succeeded",
    reason: "provider_succeeded",
    description: "The provider confirmed the refund settled",
    actor: "provider",
  },
  {
    from: "processing",
    to: "failed",
    reason: "provider_failed",
    description: "The provider reported the refund failed",
    actor: "provider",
  },
]);

export const ALL_REFUND_TRANSITIONS = REFUND_TRANSITIONS;

const REFUNDS_BY_FROM = new Map<RefundStatus, RefundTransition[]>();
for (const transition of REFUND_TRANSITIONS) {
  const bucket = REFUNDS_BY_FROM.get(transition.from);
  if (bucket) bucket.push(transition);
  else REFUNDS_BY_FROM.set(transition.from, [transition]);
}

export function isRefundStatus(value: unknown): value is RefundStatus {
  return typeof value === "string" && (REFUND_STATUSES as readonly string[]).includes(value);
}

export function isTerminalRefundStatus(status: RefundStatus): boolean {
  return TERMINAL_REFUND_STATUSES.includes(status);
}

export function isInFlightRefundStatus(status: RefundStatus): boolean {
  return IN_FLIGHT_REFUND_STATUSES.includes(status);
}

export function allowedRefundTransitions(status: RefundStatus): readonly RefundTransition[] {
  return Object.freeze([...(REFUNDS_BY_FROM.get(status) ?? [])]);
}

export interface RefundTransitionResult {
  allowed: boolean;
  transition: RefundTransition | null;
  /** The status the row should hold after applying the transition. */
  status: RefundStatus;
  message: string;
}

export function evaluateRefundTransition(
  from: RefundStatus,
  to: RefundStatus,
  reason?: RefundTransitionReason,
): RefundTransitionResult {
  const match = allowedRefundTransitions(from).find(
    (transition) => transition.to === to && (reason === undefined || transition.reason === reason),
  );
  if (!match) {
    return {
      allowed: false,
      transition: null,
      status: from,
      message: isTerminalRefundStatus(from)
        ? `Refund is already ${from}; retry with a new refund attempt instead of reopening it`
        : `Cannot move a refund from ${from} to ${to}`,
    };
  }
  return { allowed: true, transition: match, status: to, message: match.description };
}

export function canTransitionRefundStatus(from: RefundStatus, to: RefundStatus): boolean {
  return evaluateRefundTransition(from, to).allowed;
}

/**
 * Pure "apply" helper: returns the resulting status, or the unchanged status
 * plus a reason when the transition is illegal. Never throws, never mutates.
 */
export function transitionRefundStatus(
  from: RefundStatus,
  to: RefundStatus,
  reason?: RefundTransitionReason,
): RefundTransitionResult {
  return evaluateRefundTransition(from, to, reason);
}

/* -------------------------------------------------------------------------- */
/* Refund entity (domain shape, not a database row)                            */
/* -------------------------------------------------------------------------- */

/** Where a refund is executed. Manual refunds never touch a gateway API. */
export type RefundChannel = "gateway" | "manual_record";

/**
 * The domain representation of one refund attempt. Deliberately independent of
 * Supabase row types: Phase 8.2 will map a database row onto this shape.
 */
export interface PaymentRefund {
  id: string;
  paymentId: string;
  registrationId: string;
  organizationId: string;
  tournamentId: string;
  provider: PaymentProviderId;
  method: PaymentMethod;
  /** Integer minor units (paise). */
  amount: number;
  /** ISO-4217 alphabetic code, uppercase. */
  currency: string;
  status: RefundStatus;
  reason: string;
  internalNote: string | null;
  requestedBy: string;
  decidedAt: string | null;
  providerRefundId: string | null;
  providerStatus: string | null;
  providerIdempotencyKey: string | null;
  /** 1-based attempt counter, unique per payment. Drives the idempotency key. */
  attempt: number;
  createdAt: string;
  updatedAt: string;
}

/** The subset of a payment the refund domain needs. Read-only by design. */
export interface RefundablePaymentFacts {
  status: PaymentStatus;
  provider: PaymentProviderId;
  method: PaymentMethod;
  /** Integer minor units (paise) actually collected. */
  amount: number;
  currency: string;
}

/* -------------------------------------------------------------------------- */
/* Provider / method classification                                            */
/* -------------------------------------------------------------------------- */

/** True when the payment did NOT settle through a hosted gateway. */
export function isManualPayment(payment: Pick<RefundablePaymentFacts, "method">): boolean {
  return payment.method !== "gateway";
}

/**
 * True when a refund for this payment could be executed against a gateway API.
 * Requires an approved payment settled through `method = "gateway"`.
 */
export function isGatewayRefundablePayment(payment: RefundablePaymentFacts): boolean {
  return payment.status === "approved" && payment.method === "gateway";
}

/**
 * True only for an approved Cashfree gateway payment. The manual `qr_upi` /
 * `upi_qr` combination can never satisfy this, which is what keeps a manual
 * payment out of the future Cashfree refund path.
 */
export function isCashfreeRefundablePayment(payment: RefundablePaymentFacts): boolean {
  return isGatewayRefundablePayment(payment) && payment.provider === "cashfree";
}

/**
 * Phase 11 — approved gateway payment whose provider may execute refunds
 * (Cashfree or PayU). Manual payments can never satisfy this.
 */
export function isProviderRefundablePayment(payment: RefundablePaymentFacts): boolean {
  return (
    isGatewayRefundablePayment(payment) &&
    (payment.provider === "cashfree" || payment.provider === "payu")
  );
}

/** The only channel a refund for this payment may ever use. */
export function refundChannelFor(payment: RefundablePaymentFacts): RefundChannel {
  return isGatewayRefundablePayment(payment) ? "gateway" : "manual_record";
}

/* -------------------------------------------------------------------------- */
/* Money helpers (integer minor units only)                                    */
/* -------------------------------------------------------------------------- */

/** True for a value usable as money: a safe, finite, non-negative integer. */
export function isMinorUnitAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function normalizeCurrency(currency: string): string {
  return currency.trim().toUpperCase();
}

export function currencyMatches(a: string, b: string): boolean {
  return normalizeCurrency(a) === normalizeCurrency(b);
}

/* -------------------------------------------------------------------------- */
/* Refund summary (derived, never stored)                                      */
/* -------------------------------------------------------------------------- */

export type RefundCategory = "none" | "pending" | "partial" | "full";

export const REFUND_CATEGORY_LABELS: Readonly<Record<RefundCategory, string>> = Object.freeze({
  none: "Not refunded",
  pending: "Refund pending",
  partial: "Partially refunded",
  full: "Refunded",
});

export interface RefundSummary {
  /** Integer minor units collected by the payment. */
  originalAmount: number;
  successfulRefundAmount: number;
  inFlightRefundAmount: number;
  remainingRefundableAmount: number;
  category: RefundCategory;
  currency: string;
  counts: Readonly<Record<RefundStatus, number>>;
}

type RefundLike = Pick<PaymentRefund, "amount" | "status">;

function emptyCounts(): Record<RefundStatus, number> {
  return { requested: 0, processing: 0, succeeded: 0, failed: 0, cancelled: 0 };
}

/**
 * Derive everything the UI and the future server function need from the refund
 * rows themselves. Failed and cancelled refunds release their allocation, so
 * they never reduce the refundable amount.
 */
export function summarizeRefunds(
  payment: RefundablePaymentFacts,
  refunds: readonly RefundLike[] = [],
): RefundSummary {
  const counts = emptyCounts();
  let successfulRefundAmount = 0;
  let inFlightRefundAmount = 0;

  for (const refund of refunds) {
    counts[refund.status] += 1;
    if (refund.status === "succeeded") successfulRefundAmount += refund.amount;
    else if (isInFlightRefundStatus(refund.status)) inFlightRefundAmount += refund.amount;
  }

  const allocated = successfulRefundAmount + inFlightRefundAmount;
  const remainingRefundableAmount = Math.max(0, payment.amount - allocated);

  let category: RefundCategory;
  if (inFlightRefundAmount > 0) category = "pending";
  else if (successfulRefundAmount <= 0) category = "none";
  else if (successfulRefundAmount >= payment.amount) category = "full";
  else category = "partial";

  return Object.freeze({
    originalAmount: payment.amount,
    successfulRefundAmount,
    inFlightRefundAmount,
    remainingRefundableAmount,
    category,
    currency: normalizeCurrency(payment.currency),
    counts: Object.freeze(counts),
  });
}

/** Convenience: the server-authoritative remaining refundable amount. */
export function remainingRefundableAmount(
  payment: RefundablePaymentFacts,
  refunds: readonly RefundLike[] = [],
): number {
  return summarizeRefunds(payment, refunds).remainingRefundableAmount;
}

/* -------------------------------------------------------------------------- */
/* Refund request validation                                                   */
/* -------------------------------------------------------------------------- */

/** Stable, machine-readable rejection codes. Kept deliberately minimal. */
export type RefundRejectionCode =
  | "PAYMENT_NOT_APPROVED"
  | "PAYMENT_NOT_REFUNDABLE"
  | "MANUAL_PAYMENT"
  | "INVALID_AMOUNT"
  | "AMOUNT_EXCEEDS_REMAINING"
  | "CURRENCY_MISMATCH";

export const REFUND_REJECTION_MESSAGES: Readonly<Record<RefundRejectionCode, string>> =
  Object.freeze({
    PAYMENT_NOT_APPROVED: "Only a verified payment can be refunded.",
    PAYMENT_NOT_REFUNDABLE: "This payment has no refundable amount left.",
    MANUAL_PAYMENT:
      "This payment was collected manually and cannot be refunded through the payment provider.",
    INVALID_AMOUNT: "Enter a refund amount in whole paise greater than zero.",
    AMOUNT_EXCEEDS_REMAINING: "The refund amount is more than the remaining refundable amount.",
    CURRENCY_MISMATCH: "The refund currency must match the payment currency.",
  });

export interface RefundRequestInput {
  payment: RefundablePaymentFacts;
  refunds?: readonly RefundLike[];
  /** Integer minor units (paise). */
  amount: number;
  currency: string;
  /**
   * `gateway` means the caller intends to execute the refund through the
   * provider API; a manual payment is rejected outright on that channel.
   * Defaults to the only channel the payment supports.
   */
  channel?: RefundChannel;
}

export type RefundRequestDecision =
  | {
      allowed: true;
      amount: number;
      currency: string;
      channel: RefundChannel;
      summary: RefundSummary;
    }
  | {
      allowed: false;
      reason: RefundRejectionCode;
      message: string;
      summary: RefundSummary;
    };

/**
 * The single authority on whether a refund may be requested. The browser may
 * call this for optimistic UI, but Phase 8.4 must re-run the same rules
 * server-side (with a row lock) before writing anything.
 */
export function evaluateRefundRequest(input: RefundRequestInput): RefundRequestDecision {
  const { payment } = input;
  const summary = summarizeRefunds(payment, input.refunds ?? []);
  const channel = input.channel ?? refundChannelFor(payment);

  const reject = (reason: RefundRejectionCode): RefundRequestDecision => ({
    allowed: false,
    reason,
    message: REFUND_REJECTION_MESSAGES[reason],
    summary,
  });

  if (payment.status !== "approved") return reject("PAYMENT_NOT_APPROVED");

  // A gateway execution can never be requested for a manual payment: that is
  // the hard boundary protecting the Manual UPI/QR flow.
  if (channel === "gateway" && !isGatewayRefundablePayment(payment)) {
    return reject("MANUAL_PAYMENT");
  }

  if (!isMinorUnitAmount(payment.amount) || payment.amount <= 0) {
    return reject("PAYMENT_NOT_REFUNDABLE");
  }

  if (!currencyMatches(input.currency, payment.currency)) return reject("CURRENCY_MISMATCH");

  if (!isMinorUnitAmount(input.amount) || input.amount <= 0) return reject("INVALID_AMOUNT");

  if (summary.remainingRefundableAmount <= 0) return reject("PAYMENT_NOT_REFUNDABLE");

  if (input.amount > summary.remainingRefundableAmount) {
    return reject("AMOUNT_EXCEEDS_REMAINING");
  }

  return {
    allowed: true,
    amount: input.amount,
    currency: normalizeCurrency(payment.currency),
    channel,
    summary,
  };
}

/** True when at least one more refund could be requested on this payment. */
export function canRequestRefund(
  payment: RefundablePaymentFacts,
  refunds: readonly RefundLike[] = [],
): boolean {
  return evaluateRefundRequest({
    payment,
    refunds,
    amount: 1,
    currency: payment.currency,
  }).allowed;
}

/* -------------------------------------------------------------------------- */
/* Idempotency                                                                 */
/* -------------------------------------------------------------------------- */

export const REFUND_IDEMPOTENCY_PREFIX = "cm_";

const REFUND_KEY_PATTERN = /^cm_[A-Za-z0-9-]{1,64}_r[1-9][0-9]{0,3}$/;

/**
 * Deterministic refund key: the same payment and attempt always produce the
 * same key, so a retried network call reaches the same provider refund instead
 * of creating a second one.
 */
export function buildRefundIdempotencyKey(paymentId: string, attempt: number): string {
  const id = paymentId.trim();
  if (id === "") throw new Error("A refund idempotency key needs a payment id");
  if (!Number.isSafeInteger(attempt) || attempt < 1) {
    throw new Error("A refund attempt must be a positive integer");
  }
  return `${REFUND_IDEMPOTENCY_PREFIX}${id}_r${attempt}`;
}

export function isRefundIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" && REFUND_KEY_PATTERN.test(value);
}

/** The attempt number a new refund row on this payment must take. */
export function nextRefundAttempt(refunds: readonly Pick<PaymentRefund, "attempt">[] = []): number {
  return refunds.reduce((max, refund) => Math.max(max, refund.attempt), 0) + 1;
}

export type RefundRetryBlockReason = "REFUND_IN_FLIGHT";

export type RefundRetryDecision =
  | { allowed: true; attempt: number }
  | { allowed: false; reason: RefundRetryBlockReason; message: string };

/**
 * Retry semantics after a failure. A failed refund row is terminal, so a retry
 * is always a NEW attempt with a NEW key — but never while another attempt is
 * still in flight, because a lost provider response must be reconciled, not
 * re-issued under a different key.
 */
export function evaluateRefundRetry(
  refunds: readonly Pick<PaymentRefund, "attempt" | "status">[] = [],
): RefundRetryDecision {
  if (refunds.some((refund) => isInFlightRefundStatus(refund.status))) {
    return {
      allowed: false,
      reason: "REFUND_IN_FLIGHT",
      message:
        "A refund on this payment is still in progress. Wait for the provider to confirm it before trying again.",
    };
  }
  return { allowed: true, attempt: nextRefundAttempt(refunds) };
}

/* -------------------------------------------------------------------------- */
/* Registration independence                                                   */
/* -------------------------------------------------------------------------- */

/**
 * A refund is a fact about money, not about enrolment: it never moves the
 * registration. This identity function exists so the rule is testable and so no
 * later phase can quietly slip a cascade in here. Withdrawal or cancellation
 * remains a separate, explicitly recorded organizer decision.
 */
export function registrationStatusAfterRefund(current: RegistrationStatus): RegistrationStatus {
  return current;
}

/**
 * A refund never moves the payment either: the money was genuinely collected,
 * so the payment stays `approved` and the payment state machine is untouched.
 */
export function paymentStatusAfterRefund(current: PaymentStatus): PaymentStatus {
  return current;
}
