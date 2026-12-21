// Has a participant already handed in manual payment proof?
//
// One rule shared by the public flows and the proof-submission server function
// so a refresh, a revisit or a double-click can never overwrite proof that is
// already waiting for (or past) organizer review. A re-upload request puts the
// payment back to `submitted` without a screenshot, which reads as "not yet".

import type { PaymentStatus } from "./types";

export interface ProofStateInput {
  status: PaymentStatus;
  hasScreenshot: boolean;
}

export function hasSubmittedProof(payment: ProofStateInput | null | undefined): boolean {
  if (!payment || !payment.hasScreenshot) return false;
  return payment.status !== "submitted";
}

/** Proof awaiting review: a repeat submission returns it instead of replacing it. */
export function isProofAwaitingReview(payment: ProofStateInput | null | undefined): boolean {
  return hasSubmittedProof(payment) && payment!.status === "pending_verification";
}
