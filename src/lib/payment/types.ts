// Phase 3.1 — shared payment domain types (ADR-0028).
//
// Pure TypeScript. No React, no Supabase, no server functions. Every payment
// surface (public payment step, organizer settings, organizer verification)
// consumes these types rather than redeclaring them.

/**
 * A payment provider identity. `qr_upi` is the only provider implemented in
 * Phase 3; the rest are declared so later phases need no enum migration and no
 * change to the registry contract.
 */
export type PaymentProviderId =
  "qr_upi" | "bank_transfer" | "upi_intent" | "phonepe" | "razorpay" | "cashfree" | "payu";

/** How money physically reaches the organizer. */
export type PaymentMethod = "upi_qr" | "bank_transfer" | "upi_intent" | "gateway";

/**
 * Lifecycle of a single payment fact attached to one registration.
 *
 *   submitted            — a payment record exists, proof not yet attached
 *   pending_verification — proof attached, awaiting a human decision
 *   approved             — organizer accepted the payment (Phase 3.2)
 *   rejected             — organizer rejected the payment (Phase 3.2)
 */
export type PaymentStatus = "submitted" | "pending_verification" | "approved" | "rejected";

/** Manual is the only mode in Phase 3. Automatic is reserved for gateways. */
export type PaymentVerificationMode = "manual" | "automatic";

/** Organizer-configured destination for money, scoped to an organization. */
export interface OrganizationPaymentMethodConfig {
  organizationName: string;
  provider: PaymentProviderId;
  method: PaymentMethod;
  /** Storage object path of the UPI QR image (never a raw data URL). */
  qrImagePath: string | null;
  upiId: string | null;
  accountHolderName: string | null;
  instructions: string | null;
  active: boolean;
}

/** Per-tournament money settings. References a provider, never embeds one. */
export interface TournamentPaymentSettings {
  provider: PaymentProviderId | null;
  /** Minor-unit-free decimal amount. `0` means free entry. */
  entryFee: number;
  /** ISO-4217 alphabetic code, uppercase. */
  currency: string;
  customInstructions: string | null;
  allowFreeRegistration: boolean;
}

/** What a registrant submits as proof of a manual payment. */
export interface PaymentProofInput {
  screenshotPath: string | null;
  utr: string | null;
  notes: string | null;
}

/** Raised by the payment engine for any invalid configuration or proof. */
export class PaymentConfigError extends Error {
  readonly issues: readonly string[];

  constructor(message: string, issues: readonly string[] = [message]) {
    super(message);
    this.name = "PaymentConfigError";
    this.issues = Object.freeze([...issues]);
  }
}

export const DEFAULT_PAYMENT_CURRENCY = "INR";

/** Hard ceiling on an entry fee, mirrored by the SQL check constraint. */
export const MAX_ENTRY_FEE = 1_000_000;
