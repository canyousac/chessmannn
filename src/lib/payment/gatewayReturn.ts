// Phase 6.3 P0 #2 — "is this payer coming back from the provider?" (pure rule).
//
// A returning payer must never be shown a fresh `Pay ₹amount` CTA while the
// existing payment is still being reconciled server-side, otherwise they may
// start a second payment. The checkout state machine already renders the
// waiting state from its `returned` input — this module only derives that
// input, so every surface derives it the same way.

import type { PaymentStatus } from "./types";

export interface GatewayReturnInput {
  /** The `?payment=` marker the provider appends to its return URL. */
  paymentSearchParam?: string | null;
  /** Server-resolved payment status, when a payment row already exists. */
  paymentStatus?: PaymentStatus | null;
}

/**
 * True when the checkout panel must open in its "confirming your payment"
 * state instead of the initial Pay CTA.
 *
 * Two signals, both server-truth-safe:
 *   1. the provider return marker (`?payment=cashfree`);
 *   2. an existing, still-undecided gateway payment row — the intent was
 *      already created, so a new one must not be prepared just because the
 *      participant re-opened the page.
 */
export function isReturningFromGateway(input: GatewayReturnInput): boolean {
  if (input.paymentSearchParam === "cashfree") return true;
  const status = input.paymentStatus ?? null;
  return status === "submitted" || status === "pending_verification";
}
