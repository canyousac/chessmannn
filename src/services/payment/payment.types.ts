// Phase 3.1 — payment service row/payload types (ADR-0028).
//
// These mirror db/migrations/20260803000800_payment_foundation.sql,
// 20260803000900_tournament_payment_settings.sql and
// 20260803001000_registration_payments.sql. They live here rather than in
// src/integrations/supabase/types.ts because that file is generated/managed.

import type { PaymentMethod, PaymentProviderId, PaymentStatus } from "@/lib/payment";
import type {
  RegistrationApprovalMode,
  RegistrationStatus,
} from "@/services/registration/registration.types";

export interface OrganizationPaymentMethodRow {
  id: string;
  organization_id: string;
  organization_name: string;
  provider: PaymentProviderId;
  method: PaymentMethod;
  qr_image_path: string | null;
  upi_id: string | null;
  account_holder_name: string | null;
  instructions: string | null;
  active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TournamentPaymentSettingsRow {
  id: string;
  organization_id: string;
  tournament_id: string;
  provider: PaymentProviderId | null;
  entry_fee: string | number;
  currency: string;
  custom_instructions: string | null;
  allow_free_registration: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RegistrationPaymentRow {
  id: string;
  registration_id: string;
  organization_id: string;
  tournament_id: string | null;
  organization_payment_method_id: string | null;
  provider: PaymentProviderId;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: string | number;
  currency: string;
  screenshot_path: string | null;
  screenshot_uploaded_at: string | null;
  utr: string | null;
  notes: string | null;
  submitted_at: string;
  verified_by: string | null;
  verified_at: string | null;
  verification_note: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Cashfree Phase 1 — gateway columns added by
 * `20260850000000_payment_gateway_contract.sql`.
 *
 * Kept as a separate, fully optional shape so no existing read path changes:
 * `REGISTRATION_PAYMENT_COLUMNS` still selects only the pre-existing columns,
 * and manual `qr_upi` rows (where all of these are NULL) stay valid.
 */
export interface RegistrationPaymentGatewayFields {
  provider_order_id?: string | null;
  provider_payment_id?: string | null;
  provider_status?: string | null;
  provider_idempotency_key?: string | null;
  attempt_count?: number | null;
  paid_at?: string | null;
  failure_reason?: string | null;
  original_amount?: string | number | null;
  coupon_discount?: string | number | null;
  coupon_code?: string | null;
}

/** A payment row read with the gateway columns included (Phase 2 onwards). */
export type RegistrationPaymentGatewayRow = RegistrationPaymentRow &
  RegistrationPaymentGatewayFields;

/** Processing state of an inbound provider webhook event. */
export type PaymentEventProcessingStatus = "received" | "processed" | "failed" | "ignored";

/**
 * Gateway columns added to `registration_payment_events`. All optional: every
 * historical row is an internal audit entry with `provider = null`.
 */
export interface RegistrationPaymentEventGatewayFields {
  provider?: PaymentProviderId | null;
  provider_event_id?: string | null;
  processing_status?: PaymentEventProcessingStatus | null;
  processed_at?: string | null;
  error_message?: string | null;
}

/** Non-PII projection returned by `public_payment_context`. */
export interface PublicPaymentContext {
  registration: {
    reference: string;
    status: RegistrationStatus;
    tournamentName: string | null;
    approvalMode: RegistrationApprovalMode | null;
  };
  /** Server-resolved requirement, from the shared payment engine. */
  requirement: {
    required: boolean;
    ready: boolean;
    amount: number;
    currency: string;
    formattedAmount: string;
    provider: PaymentProviderId | null;
    method: PaymentMethod | null;
    requiresProofUpload: boolean;
    reason: string;
  };
  /** What the payer needs on screen. Null when no payment is due. */
  instructions: {
    organizationName: string;
    upiId: string | null;
    accountHolderName: string | null;
    /** Optional UPI-linked mobile number, when the organizer configured one. */
    mobileNumber: string | null;
    qrImagePath: string | null;
    /** Organization-level copy followed by tournament-level copy. */
    text: string[];
  } | null;
  /** An existing payment attempt for this registration, when one exists. */
  payment: {
    status: PaymentStatus;
    amount: number;
    currency: string;
    utr: string | null;
    hasScreenshot: boolean;
    submittedAt: string;
    /**
     * Set while an organizer is waiting for a replacement screenshot. The
     * registration stays active; only the proof is missing again.
     */
    reuploadRequestedAt: string | null;
    /** The organizer's reason, shown back to the registrant. */
    verificationNote: string | null;
  } | null;
  /**
   * Phase 5 — hosted-checkout availability, resolved SERVER-SIDE. `enabled` is
   * false unless the deployment opted into the sandbox gateway flow; the
   * provider registry still reports Cashfree as unavailable globally.
   */
  gateway: {
    enabled: boolean;
    provider: PaymentProviderId | null;
    /** "sandbox" for Cashfree, "test" for PayU (Phase 9.2). */
    mode: "sandbox" | "test" | "live" | null;
    /** Machine-readable gate reason, safe to show in support tooling. */
    reason: string;
  };
  /** Organizer opt-in: show the "I'll pay later" escape hatch. */
  allowPayLater: boolean;
  /** Storage prefix the anonymous uploader is allowed to write into. */
  uploadPrefix: string;
  /** Private bucket holding proofs. */
  proofBucket: string;
  /** Public bucket holding organizer QR images. */
  qrBucket: string;
}

export interface PublicPaymentReceipt {
  reference: string;
  paymentStatus: PaymentStatus;
  registrationStatus: RegistrationStatus;
  amount: number;
  currency: string;
  formattedAmount: string;
  utr: string | null;
  submittedAt: string;
}

// ---------------------------------------------------------------------------
// Phase 5 — participant hosted checkout (Cashfree sandbox)
// ---------------------------------------------------------------------------

/** Result of starting (or resuming) a hosted checkout. No credential inside. */
export type GatewayCheckoutStart =
  | {
      ok: true;
      /** Short-lived hosted-checkout handle used by the provider SDK. */
      paymentSessionId: string | null;
      providerOrderId: string;
      mode: "sandbox";
      amount: number;
      currency: string;
      formattedAmount: string;
      attempt: number;
      paymentStatus: PaymentStatus;
      reused: boolean;
      alreadyPaid: boolean;
    }
  | { ok: false; reason: string; message: string };

/** Server-verified checkout state, used by the return screen and the poller. */
export interface GatewayCheckoutState {
  /** Outcome of the server-side reconciliation pass. */
  result: string;
  paymentStatus: PaymentStatus | null;
  registrationStatus: RegistrationStatus | null;
  confirmed: boolean;
  failureReason: string | null;
  attempt: number;
}
