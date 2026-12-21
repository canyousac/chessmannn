// Phase 6.3 P0 #1 — manual proof isolation (pure engine rule).
//
// A tournament settles either manually (organizer reads a screenshot) or
// through a hosted gateway (the provider confirms server-side). The manual
// proof path belongs to the manual methods ONLY. This module owns that single
// rule so the server function, the database guard and the tests all say the
// same thing.

import type { PaymentMethod } from "./types";

/** Database/typed error code raised when manual proof is not acceptable. */
export const PAYMENT_MANUAL_NOT_ALLOWED = "PAYMENT_MANUAL_NOT_ALLOWED";

export const PAYMENT_MANUAL_NOT_ALLOWED_MESSAGE =
  "This tournament is paid through the secure online checkout. A payment screenshot cannot be submitted.";

/** True when a manual payment proof may be submitted for this method. */
export function isManualProofAllowed(method: PaymentMethod | null | undefined): boolean {
  return method != null && method !== "gateway";
}
