// Phase 7.4 — organizer-facing payment wording, per payment method.
//
// Pure. Display only: no status is changed, no transition is decided here and
// no event record is rewritten. A gateway (Cashfree) payment is settled by the
// provider, so the organizer must read it as an automatically processed
// payment — never as a manual proof awaiting verification. Manual methods
// (`upi_qr`, `bank_transfer`, `upi_intent`) keep their existing copy
// byte-for-byte: this module only branches, it never rewrites manual wording.
//
// Method-awareness always comes from the stored `provider` / `method` columns
// (Phase 7.3 projection) through `isGatewayPayment` — never from `status`,
// and never from whether a screenshot happens to exist.

import { isGatewayPayment } from "./organizerDecision";
import { needsPaymentReupload, paymentStatusLabel, type PaymentReuploadState } from "./status";
import type { PaymentMethod, PaymentStatus } from "./types";

export interface OrganizerPaymentMethodFacts {
  provider?: string | null;
  method?: string | null;
}

const PROVIDER_LABELS: Readonly<Record<string, string>> = Object.freeze({
  cashfree: "Cashfree",
  manual: "Manual",
});

const METHOD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  gateway: "Gateway",
  upi_qr: "UPI / QR",
  upi_intent: "UPI intent",
  bank_transfer: "Bank transfer",
});

function titleize(value: string): string {
  return value.replace(/_/g, " ").replace(/^\w/, (char) => char.toUpperCase());
}

export function paymentProviderLabel(provider: string | null | undefined): string {
  if (!provider) return "Manual";
  return PROVIDER_LABELS[provider] ?? titleize(provider);
}

export function paymentMethodLabel(method: string | null | undefined): string {
  if (!method) return "Manual UPI / QR";
  return METHOD_LABELS[method] ?? titleize(method);
}

/** True when the organizer should see the automatic (gateway) experience. */
export function isOrganizerGatewayPayment(facts: OrganizerPaymentMethodFacts): boolean {
  return isGatewayPayment((facts.method ?? null) as PaymentMethod | null);
}

/**
 * The compact method indicator in the payment table, e.g. `Cashfree · Gateway`.
 * Manual rows keep manual terminology.
 */
export function organizerPaymentMethodLabel(facts: OrganizerPaymentMethodFacts): string {
  if (!isOrganizerGatewayPayment(facts)) {
    return facts.method ? paymentMethodLabel(facts.method) : "Manual UPI / QR";
  }
  return `${paymentProviderLabel(facts.provider)} · ${paymentMethodLabel(facts.method ?? "gateway")}`;
}

/**
 * Organizer-friendly status wording. Gateway rows never read like a manual
 * verification queue item; manual rows fall through to the existing labels.
 */
export function organizerPaymentStatusLabel(
  status: PaymentStatus,
  facts: OrganizerPaymentMethodFacts & PaymentReuploadState = {},
): string {
  if (!isOrganizerGatewayPayment(facts)) {
    return paymentStatusLabel(status, facts);
  }
  const provider = paymentProviderLabel(facts.provider);
  switch (status) {
    case "approved":
      return `Paid via ${provider}`;
    case "rejected":
      return "Payment failed";
    default:
      return "Awaiting payment";
  }
}

/**
 * The read-only sentence shown instead of manual verification controls.
 * Returns null for manual payments so their workflow is untouched.
 */
export function gatewayVerificationNotice(
  status: PaymentStatus,
  facts: OrganizerPaymentMethodFacts = {},
): string | null {
  if (!isOrganizerGatewayPayment(facts)) return null;
  const provider = paymentProviderLabel(facts.provider);
  switch (status) {
    case "approved":
      return `Automatically verified by ${provider} — no manual action required`;
    case "rejected":
      return "Payment failed — no manual verification required";
    default:
      return `Waiting for ${provider} confirmation`;
  }
}

/** True when the manual proof/verification UI may be rendered at all. */
export function showsManualProofUi(facts: OrganizerPaymentMethodFacts): boolean {
  return !isOrganizerGatewayPayment(facts);
}

/** Convenience for a manual row: the existing re-upload aware label. */
export function manualNeedsReupload(
  status: PaymentStatus,
  facts: PaymentReuploadState & OrganizerPaymentMethodFacts,
): boolean {
  if (isOrganizerGatewayPayment(facts)) return false;
  return needsPaymentReupload(status, facts);
}

// ---------------------------------------------------------------------------
// Timeline wording (display only — event types and records are unchanged)
// ---------------------------------------------------------------------------

export const GATEWAY_TIMELINE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  payment_submitted: "Payment initiated",
  gateway_intent: "Cashfree order created",
  gateway_intent_reused: "Cashfree order reused",
  // Phase 7.6 — a provider notification is not a confirmation. The wording is
  // derived from the outcome the event actually carried (see below); these stay
  // as the neutral fallback when no outcome is known.
  gateway_webhook: "Payment awaiting confirmation",
  gateway_reconcile: "Payment awaiting confirmation",
  payment_approved: "Payment approved",
  payment_rejected: "Payment failed",
  payment_pending: "Payment awaiting confirmation",
  gateway_confirmed: "Payment confirmed",
});

/** Event types whose wording depends on the outcome the event carried. */
const OUTCOME_DRIVEN = new Set(["gateway_webhook", "gateway_reconcile"]);

export interface GatewayTimelineInput {
  eventType: string;
  note?: string | null;
  toStatus?: string | null;
  /** Gateway provider of the payment, so order wording names the right one. */
  provider?: string | null;
}

const PROVIDER_NAMES: Readonly<Record<string, string>> = { payu: "PayU", cashfree: "Cashfree" };

/**
 * Human-readable label for a gateway timeline event. Returns null when the
 * event has no gateway wording, so the caller keeps the existing manual label.
 *
 * Phase 7.6 — provider notifications are labelled by their result, never as a
 * confirmation while the payment is still pending.
 */
export function gatewayTimelineLabel(input: GatewayTimelineInput): string | null {
  const reused =
    input.eventType === "gateway_intent" && (input.note ?? "").toLowerCase().includes("reus");
  if (reused) return GATEWAY_TIMELINE_LABELS["gateway_intent_reused"] as string;

  // Wording only: the order label used to say "Cashfree" for every provider.
  const providerName = input.provider ? PROVIDER_NAMES[input.provider] : undefined;
  if (providerName && providerName !== "Cashfree") {
    if (input.eventType === "gateway_intent") return `${providerName} order created`;
    if (input.eventType === "gateway_order_created") return `${providerName} checkout opened`;
  }

  if (OUTCOME_DRIVEN.has(input.eventType)) {
    if (input.toStatus === "approved")
      return GATEWAY_TIMELINE_LABELS["gateway_confirmed"] as string;
    if (input.toStatus === "rejected") return GATEWAY_TIMELINE_LABELS["payment_rejected"] as string;
    return GATEWAY_TIMELINE_LABELS[input.eventType] as string;
  }

  const direct = GATEWAY_TIMELINE_LABELS[input.eventType];
  if (direct) return direct;

  if (input.toStatus === "approved") return GATEWAY_TIMELINE_LABELS["payment_approved"] as string;
  if (input.toStatus === "rejected") return GATEWAY_TIMELINE_LABELS["payment_rejected"] as string;
  return null;
}
