// Phase 3.1 — the payment state machine (ADR-0028 §5).
//
// Mirrors src/lib/registration/status.ts deliberately: the same shape, the same
// `phase` tagging for transitions that are legal but belong to a later phase.
// Payment status is a *fact about money*; registration status stays the
// authority on enrollment. Nothing here touches the registration machine.

import type { PaymentProofInput, PaymentStatus } from "./types";

export const PAYMENT_STATUSES: readonly PaymentStatus[] = Object.freeze([
  "submitted",
  "pending_verification",
  "approved",
  "rejected",
]);

/** No further transition is legal once a payment is approved. */
export const TERMINAL_PAYMENT_STATUSES: readonly PaymentStatus[] = Object.freeze(["approved"]);

export const PAYMENT_STATUS_LABELS: Readonly<Record<PaymentStatus, string>> = Object.freeze({
  submitted: "Awaiting proof",
  pending_verification: "Awaiting verification",
  approved: "Payment verified",
  rejected: "Payment rejected",
});

export type PaymentTransitionReason =
  "proof_uploaded" | "proof_replaced" | "verify" | "reject" | "resubmit" | "request_reupload";

export interface PaymentTransition {
  from: PaymentStatus;
  to: PaymentStatus;
  reason: PaymentTransitionReason;
  description: string;
  /**
   * `phase_3_1` transitions came with the payment foundation, `phase_3_5` with
   * organizer verification. Both are reachable now; `reserved` are not.
   */
  phase: "phase_3_1" | "phase_3_5" | "reserved";
}

const TRANSITIONS: readonly PaymentTransition[] = Object.freeze([
  {
    from: "submitted",
    to: "pending_verification",
    reason: "proof_uploaded",
    description: "Registrant uploaded a payment screenshot",
    phase: "phase_3_1",
  },
  {
    from: "pending_verification",
    to: "pending_verification",
    reason: "proof_replaced",
    description: "Registrant replaced the payment screenshot",
    phase: "phase_3_1",
  },
  {
    from: "pending_verification",
    to: "approved",
    reason: "verify",
    description: "Organizer verified the payment",
    phase: "phase_3_5",
  },
  {
    from: "pending_verification",
    to: "rejected",
    reason: "reject",
    description: "Organizer rejected the payment",
    phase: "phase_3_5",
  },
  {
    from: "submitted",
    to: "rejected",
    reason: "reject",
    description: "Organizer rejected the payment before proof arrived",
    phase: "phase_3_5",
  },
  {
    from: "rejected",
    to: "pending_verification",
    reason: "resubmit",
    description: "Registrant uploaded a replacement screenshot",
    phase: "phase_3_5",
  },
  // Phase 3.5 — "request re-upload" is not a new workflow: it returns the
  // payment to `submitted`, the same state a registration sits in before proof
  // arrives, so the existing upload path resumes unchanged.
  {
    from: "pending_verification",
    to: "submitted",
    reason: "request_reupload",
    description: "Organizer asked the registrant for a new screenshot",
    phase: "phase_3_5",
  },
  {
    from: "rejected",
    to: "submitted",
    reason: "request_reupload",
    description: "Organizer reopened a rejected payment for a new screenshot",
    phase: "phase_3_5",
  },
]);

export const ALL_PAYMENT_TRANSITIONS = TRANSITIONS;

const BY_FROM = new Map<PaymentStatus, PaymentTransition[]>();
for (const transition of TRANSITIONS) {
  const bucket = BY_FROM.get(transition.from);
  if (bucket) bucket.push(transition);
  else BY_FROM.set(transition.from, [transition]);
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === "string" && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

export function isTerminalPaymentStatus(status: PaymentStatus): boolean {
  return TERMINAL_PAYMENT_STATUSES.includes(status);
}

export function allowedPaymentTransitions(status: PaymentStatus): readonly PaymentTransition[] {
  return Object.freeze([...(BY_FROM.get(status) ?? [])]);
}

export interface PaymentTransitionResult {
  allowed: boolean;
  transition: PaymentTransition | null;
  message: string;
}

export function evaluatePaymentTransition(
  from: PaymentStatus,
  to: PaymentStatus,
  reason?: PaymentTransitionReason,
): PaymentTransitionResult {
  const match = allowedPaymentTransitions(from).find(
    (transition) => transition.to === to && (reason === undefined || transition.reason === reason),
  );
  if (!match) {
    return {
      allowed: false,
      transition: null,
      message: `Cannot move a payment from ${from} to ${to}`,
    };
  }
  return { allowed: true, transition: match, message: match.description };
}

export function canTransitionPayment(from: PaymentStatus, to: PaymentStatus): boolean {
  return evaluatePaymentTransition(from, to).allowed;
}

/** True when the transition is implemented today (Phase 3.1 or Phase 3.5). */
export function isReachableNow(from: PaymentStatus, to: PaymentStatus): boolean {
  const result = evaluatePaymentTransition(from, to);
  return result.allowed && result.transition?.phase !== "reserved";
}

/**
 * The status a freshly recorded payment starts in. A payment with proof
 * attached is immediately awaiting verification; without proof it is only
 * `submitted`.
 */
export function initialPaymentStatus(
  proof: Pick<PaymentProofInput, "screenshotPath">,
): PaymentStatus {
  return proof.screenshotPath && proof.screenshotPath.trim() !== ""
    ? "pending_verification"
    : "submitted";
}

/** Payment statuses that still need an organizer decision. */
export function isAwaitingVerification(status: PaymentStatus): boolean {
  return status === "submitted" || status === "pending_verification";
}

/** Label used whenever the organizer is waiting for a replacement screenshot. */
export const PAYMENT_NEEDS_REUPLOAD_LABEL = "Needs re-upload";

export interface PaymentReuploadState {
  reuploadRequestedAt?: string | null;
  hasScreenshot?: boolean;
}

/**
 * "Needs re-upload" is not a status: it is `submitted` with no proof attached
 * after an organizer asked for a new screenshot. The registration stays active.
 */
export function needsPaymentReupload(
  status: PaymentStatus,
  state: PaymentReuploadState = {},
): boolean {
  return (
    status === "submitted" && state.hasScreenshot !== true && Boolean(state.reuploadRequestedAt)
  );
}

/** Display label for a payment, honouring the re-upload request. */
export function paymentStatusLabel(
  status: PaymentStatus,
  state: PaymentReuploadState = {},
): string {
  return needsPaymentReupload(status, state)
    ? PAYMENT_NEEDS_REUPLOAD_LABEL
    : PAYMENT_STATUS_LABELS[status];
}
