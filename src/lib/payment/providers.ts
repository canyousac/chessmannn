// Phase 3.1 — the payment provider registry (ADR-0028 §3).
//
// One entry per provider, describing capabilities rather than behaviour. The
// public payment step, the settings validator and the state machine all read
// capabilities from here, so adding PhonePe/Razorpay/Cashfree later is a new
// entry plus a driver — never a change to the calling code.

import { PaymentConfigError, type PaymentMethod, type PaymentProviderId } from "./types";

export interface PaymentProviderCapabilities {
  /** The registrant must upload a screenshot for this provider. */
  requiresProofUpload: boolean;
  /** A UTR / reference number field is meaningful. */
  supportsUtr: boolean;
  /** The organizer configures a QR image. */
  requiresQrImage: boolean;
  /** The organizer configures a UPI ID. */
  supportsUpiId: boolean;
  /** The provider can confirm payment without a human. */
  automaticVerification: boolean;
  /** The provider redirects the payer to a hosted checkout. */
  redirects: boolean;
  /**
   * Phase 8.3 — the provider can EXECUTE a refund through its own API.
   * False for every manual provider: a manual refund is *recorded* by a human,
   * never executed here. The future refund workflow reads this flag instead of
   * importing provider-specific code.
   */
  supportsRefunds: boolean;
  /**
   * Phase 9.1 — optional explicit declarations for newer gateways. Absent means
   * "not declared"; callers must treat that as false.
   */
  supportsPayments?: boolean;
  supportsWebhooks?: boolean;
  supportsHostedCheckout?: boolean;
}

export interface PaymentProviderEntry {
  id: PaymentProviderId;
  label: string;
  description: string;
  method: PaymentMethod;
  /** False for providers declared but not implemented yet. */
  available: boolean;
  /** The phase that turns this provider on. */
  phase: string;
  capabilities: PaymentProviderCapabilities;
}

const RESERVED_GATEWAY: PaymentProviderCapabilities = Object.freeze({
  requiresProofUpload: false,
  supportsUtr: true,
  requiresQrImage: false,
  supportsUpiId: false,
  automaticVerification: true,
  redirects: true,
  supportsRefunds: false,
});

export const PAYMENT_PROVIDERS: Readonly<Record<PaymentProviderId, PaymentProviderEntry>> =
  Object.freeze({
    qr_upi: Object.freeze({
      id: "qr_upi",
      label: "UPI QR payment",
      description: "The registrant scans a UPI QR code and uploads a payment screenshot.",
      method: "upi_qr",
      available: true,
      phase: "phase_3.1",
      capabilities: Object.freeze({
        requiresProofUpload: true,
        supportsUtr: true,
        requiresQrImage: true,
        supportsUpiId: true,
        automaticVerification: false,
        redirects: false,
        supportsRefunds: false,
      }),
    }),
    bank_transfer: Object.freeze({
      id: "bank_transfer",
      label: "Bank transfer",
      description: "The registrant transfers to a bank account and uploads a receipt.",
      method: "bank_transfer",
      available: false,
      phase: "reserved",
      capabilities: Object.freeze({
        requiresProofUpload: true,
        supportsUtr: true,
        requiresQrImage: false,
        supportsUpiId: false,
        automaticVerification: false,
        redirects: false,
        supportsRefunds: false,
      }),
    }),
    upi_intent: Object.freeze({
      id: "upi_intent",
      label: "UPI intent link",
      description: "A deep link opens the registrant's UPI app with the amount prefilled.",
      method: "upi_intent",
      available: false,
      phase: "reserved",
      capabilities: Object.freeze({
        requiresProofUpload: true,
        supportsUtr: true,
        requiresQrImage: false,
        supportsUpiId: true,
        automaticVerification: false,
        redirects: false,
        supportsRefunds: false,
      }),
    }),
    phonepe: Object.freeze({
      id: "phonepe",
      label: "PhonePe",
      description: "Hosted PhonePe checkout with webhook confirmation.",
      method: "gateway",
      available: false,
      phase: "reserved",
      capabilities: RESERVED_GATEWAY,
    }),
    razorpay: Object.freeze({
      id: "razorpay",
      label: "Razorpay",
      description: "Hosted Razorpay checkout with webhook confirmation.",
      method: "gateway",
      available: false,
      phase: "reserved",
      capabilities: RESERVED_GATEWAY,
    }),
    cashfree: Object.freeze({
      id: "cashfree",
      label: "Cashfree",
      description: "Hosted Cashfree checkout with webhook confirmation.",
      method: "gateway",
      available: false,
      phase: "reserved",
      // Phase 8.3: Cashfree is the only provider with a refund adapter. This
      // declares CAPABILITY only — `available: false` still keeps the provider
      // off, and the sandbox gate still governs any real call.
      capabilities: Object.freeze({ ...RESERVED_GATEWAY, supportsRefunds: true }),
    }),
    payu: Object.freeze({
      id: "payu",
      label: "PayU",
      description: "Hosted PayU checkout with server-side hash verification.",
      method: "gateway",
      // Checkout is gated by the PayU enablement layer (not this flag). Phase 11
      // declares refund CAPABILITY; execution also needs PAYU_REFUNDS_ENABLED.
      available: false,
      phase: "phase_9.1",
      capabilities: Object.freeze({
        ...RESERVED_GATEWAY,
        supportsRefunds: true,
        supportsPayments: true,
        supportsWebhooks: true,
        supportsHostedCheckout: true,
      }),
    }),
  });

export const PAYMENT_PROVIDER_IDS: readonly PaymentProviderId[] = Object.freeze(
  Object.keys(PAYMENT_PROVIDERS) as PaymentProviderId[],
);

export function isPaymentProviderId(value: unknown): value is PaymentProviderId {
  return typeof value === "string" && value in PAYMENT_PROVIDERS;
}

/** Registry lookup. Throws for unknown ids so callers never guess. */
export function getPaymentProvider(id: PaymentProviderId): PaymentProviderEntry {
  const entry = PAYMENT_PROVIDERS[id];
  if (!entry) throw new PaymentConfigError(`Unknown payment provider "${String(id)}"`);
  return entry;
}

/** Providers an organizer may select today. */
export function listAvailablePaymentProviders(): readonly PaymentProviderEntry[] {
  return Object.freeze(PAYMENT_PROVIDER_IDS.map(getPaymentProvider).filter((p) => p.available));
}

/** Providers declared for later phases, for documentation and settings copy. */
export function listReservedPaymentProviders(): readonly PaymentProviderEntry[] {
  return Object.freeze(PAYMENT_PROVIDER_IDS.map(getPaymentProvider).filter((p) => !p.available));
}

export function isPaymentProviderAvailable(id: PaymentProviderId): boolean {
  return getPaymentProvider(id).available;
}

/** Guard used by every write path before a provider is persisted. */
export function assertPaymentProviderAvailable(id: PaymentProviderId): PaymentProviderEntry {
  const entry = getPaymentProvider(id);
  if (!entry.available) {
    throw new PaymentConfigError(
      `Payment provider "${entry.label}" is reserved for a later phase`,
      [`provider "${id}" is not available yet`],
    );
  }
  return entry;
}

/** The method a provider settles through. */
export function providerMethod(id: PaymentProviderId): PaymentMethod {
  return getPaymentProvider(id).method;
}
