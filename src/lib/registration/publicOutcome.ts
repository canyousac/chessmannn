// Public-facing registration outcome (Phase 4 presentation derivation).
//
// Pure. Owns no state and introduces no new domain status: it folds the
// authoritative registration status, the authoritative payment status and the
// confirmation verdict into the three outcomes a registrant can actually be
// shown — confirmed, rejected or still pending.
//
// An organizer rejection is recorded as a rejected PAYMENT decision while the
// registration row may legitimately stay `pending`. The domain is right; the
// registrant-facing presentation of that pair is "Registration Rejected".

import type { PaymentMethod, PaymentStatus } from "@/lib/payment/types";
import type { RegistrationStatus } from "@/services/registration/registration.types";

import type { ConfirmationState } from "./confirmation";

export type PublicRegistrationOutcome = "confirmed" | "rejected" | "pending";

export interface PublicRegistrationOutcomeInput {
  registrationStatus: RegistrationStatus;
  /** Live payment status, or null when no payment fact exists. */
  paymentStatus?: PaymentStatus | null;
  /**
   * Method of the live payment. A `gateway` payment can never be rejected by an
   * organizer (DB raises PAYMENT_GATEWAY_NOT_MANUAL), so its `rejected` status is
   * a recoverable provider failure (wrong UPI PIN, cancel, timeout) — retryable
   * via prepare_gateway_payment_intent — never a registration rejection.
   */
  paymentMethod?: PaymentMethod | null;
  /** Derived confirmation state, when the caller already has it. */
  confirmationState?: ConfirmationState | null;
  /** Issued only once a registration is confirmed. */
  registrationNumber?: string | null;
}

/** Registration statuses that are a final "no" for the registrant. */
const REJECTED_REGISTRATION_STATUSES: readonly RegistrationStatus[] = Object.freeze([
  "rejected",
  "cancelled",
]);

export function resolvePublicRegistrationOutcome(
  input: PublicRegistrationOutcomeInput,
): PublicRegistrationOutcome {
  const confirmed =
    input.confirmationState === "confirmed" ||
    input.registrationStatus === "approved" ||
    input.registrationStatus === "checked_in" ||
    (input.registrationNumber ?? null) !== null;
  // Confirmation always wins: a confirmed entry is never presented as rejected.
  if (confirmed) return "confirmed";

  if (REJECTED_REGISTRATION_STATUSES.includes(input.registrationStatus)) return "rejected";
  // A rejected payment is a final organizer decision. Re-upload requests move
  // the payment back to `submitted`, so they never reach this branch.
  if (input.paymentStatus === "rejected" && input.paymentMethod !== "gateway") return "rejected";

  return "pending";
}

export function isPublicRegistrationRejected(input: PublicRegistrationOutcomeInput): boolean {
  return resolvePublicRegistrationOutcome(input) === "rejected";
}
