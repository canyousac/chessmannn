// Phase 6.3 P1 #1 — participant-facing payment wording, per payment method.
//
// Pure. The payment STATUS values are unchanged: only the words shown to the
// participant differ. A gateway (Cashfree) payer never uploads a screenshot, so
// manual wording ("Awaiting proof", "no screenshot has been uploaded yet") is
// wrong and alarming for them. Manual methods (`upi_qr`, `bank_transfer`,
// `upi_intent`) keep the existing copy byte-for-byte.

import { PAYMENT_STATUS_LABELS, needsPaymentReupload, type PaymentReuploadState } from "./status";
import type { PaymentMethod, PaymentStatus } from "./types";
import { PAYMENT_NEEDS_REUPLOAD_LABEL } from "./status";

export interface ParticipantPaymentMethodFacts {
  /** The method actually recorded on (or resolved for) the payment. */
  method?: PaymentMethod | null;
}

/** True when the payment is handled by a hosted gateway, not a manual proof. */
export function isGatewayPaymentMethod(method: PaymentMethod | null | undefined): boolean {
  return method === "gateway";
}

/** Gateway-specific labels. Only the two waiting states differ. */
export const GATEWAY_PAYMENT_STATUS_LABELS: Readonly<Record<PaymentStatus, string>> = Object.freeze(
  {
    submitted: "Awaiting payment confirmation",
    pending_verification: "Awaiting payment confirmation",
    approved: PAYMENT_STATUS_LABELS.approved,
    rejected: PAYMENT_STATUS_LABELS.rejected,
  },
);

export const GATEWAY_PAYMENT_STATUS_DESCRIPTIONS: Readonly<Record<PaymentStatus, string>> =
  Object.freeze({
    submitted: "Waiting for the payment provider to confirm your payment.",
    pending_verification: "Waiting for the payment provider to confirm your payment.",
    approved: "Your payment has been confirmed.",
    rejected: "The payment was not completed. You can try paying again.",
  });

/**
 * The label a participant should see for a payment. Determined by the actual
 * payment method, never by `status` alone.
 */
export function participantPaymentStatusLabel(
  status: PaymentStatus,
  facts: ParticipantPaymentMethodFacts & PaymentReuploadState = {},
): string {
  if (isGatewayPaymentMethod(facts.method)) return GATEWAY_PAYMENT_STATUS_LABELS[status];
  return needsPaymentReupload(status, facts)
    ? PAYMENT_NEEDS_REUPLOAD_LABEL
    : PAYMENT_STATUS_LABELS[status];
}

/**
 * The sentence shown under the label. Returns null for manual methods so the
 * caller keeps whatever copy it already renders.
 */
export function gatewayPaymentStatusDescription(
  status: PaymentStatus,
  facts: ParticipantPaymentMethodFacts = {},
): string | null {
  if (!isGatewayPaymentMethod(facts.method)) return null;
  return GATEWAY_PAYMENT_STATUS_DESCRIPTIONS[status];
}
