// Phase 7.2 — organizer manual decisions belong to manual payments only.
//
// Pure. A gateway (Cashfree) payment is verified by the provider through the
// webhook/reconciliation path, so an organizer must never approve, reject or
// request a re-upload for it — that would drag an automatically settled
// payment back into the manual verification queue. Manual (`upi_qr`,
// `bank_transfer`, `upi_intent`) payments keep the existing decisions
// byte-for-byte: this module only removes decisions, never adds one, and the
// payment state machine stays the single authority on legality.

import { isGatewayPaymentMethod } from "./participantWording";
import type { PaymentMethod, PaymentStatus } from "./types";
import { availableDecisions, type PaymentDecision } from "./verification";

/** Database/typed error code raised when a manual decision hits a gateway row. */
export const PAYMENT_GATEWAY_NOT_MANUAL = "PAYMENT_GATEWAY_NOT_MANUAL";

export const PAYMENT_GATEWAY_NOT_MANUAL_MESSAGE =
  "This payment is confirmed automatically by the payment provider and cannot be decided manually.";

/** True when the payment settles through a hosted gateway. */
export function isGatewayPayment(method: PaymentMethod | null | undefined): boolean {
  return isGatewayPaymentMethod(method);
}

/** True when an organizer may take manual decisions on this payment. */
export function allowsManualDecision(method: PaymentMethod | null | undefined): boolean {
  return !isGatewayPayment(method);
}

export interface OrganizerDecisionContext {
  status: PaymentStatus;
  method?: PaymentMethod | null;
}

/**
 * Decisions an organizer can take right now. Gateway payments expose none;
 * manual payments fall through to the existing state-machine derivation.
 */
export function organizerDecisionsFor(
  context: OrganizerDecisionContext,
): readonly PaymentDecision[] {
  if (isGatewayPayment(context.method)) return Object.freeze([]);
  return availableDecisions(context.status);
}
