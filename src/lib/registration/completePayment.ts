// When the public status page offers "Complete payment".
//
// Pure decision over the server status payload + the authoritative fee
// requirement. The button only links back into the existing payment step for
// this same registration token; settlement stays with the provider webhook /
// server-side verification.

import type { PaymentMethod, PaymentStatus } from "@/lib/payment/types";

const CLOSED_REGISTRATION = new Set(["rejected", "cancelled", "withdrawn"]);

export interface CompletePaymentInput {
  registrationStatus: string;
  feeRequired: boolean;
  paymentStatus: PaymentStatus | null;
  paymentMethod: PaymentMethod | null;
}

export function canCompletePayment(input: CompletePaymentInput): boolean {
  if (!input.feeRequired) return false;
  if (CLOSED_REGISTRATION.has(input.registrationStatus)) return false;
  // Payment step skipped entirely.
  if (input.paymentStatus === null) return true;
  if (input.paymentStatus === "approved") return false;
  // Gateway payment awaiting PayU confirmation: the resume screen only runs a
  // server-side status check for the same attempt (never a second checkout).
  if (input.paymentStatus === "pending_verification") return input.paymentMethod === "gateway";
  // Gateway checkout started but not settled, or a failed gateway attempt.
  if (input.paymentMethod === "gateway") return true;
  // Manual payment still awaiting proof upload.
  return input.paymentStatus === "submitted";
}
