// Phase 3.1 — does this registration need a payment step? (ADR-0028 §6)
//
// The single answer consumed by the public route, the service layer and the SQL
// write path's TypeScript mirror. A free entry (fee 0) skips payment entirely;
// a paid entry with no usable organizer configuration is *required but not
// ready*, which the UI shows as "contact the organizer" instead of pretending
// the registration is complete.

import { getPaymentProvider } from "./providers";
import { formatPaymentAmount } from "./settings";
import type {
  OrganizationPaymentMethodConfig,
  PaymentMethod,
  PaymentProviderId,
  TournamentPaymentSettings,
} from "./types";

export interface PaymentRequirement {
  /** True when the registrant must complete a payment step. */
  required: boolean;
  /** True when the organizer configuration is complete enough to collect money. */
  ready: boolean;
  amount: number;
  currency: string;
  formattedAmount: string;
  provider: PaymentProviderId | null;
  method: PaymentMethod | null;
  /** True when the registrant must upload a screenshot. */
  requiresProofUpload: boolean;
  /** Human-readable explanation of the decision. */
  reason: string;
}

export interface PaymentRequirementInput {
  settings: TournamentPaymentSettings | null;
  /** The active organization payment configuration, when one exists. */
  method: OrganizationPaymentMethodConfig | null;
}

const FREE: Omit<PaymentRequirement, "currency" | "formattedAmount" | "reason"> = {
  required: false,
  ready: true,
  amount: 0,
  provider: null,
  method: null,
  requiresProofUpload: false,
};

export function resolvePaymentRequirement(input: PaymentRequirementInput): PaymentRequirement {
  const settings = input.settings;
  const currency = settings?.currency ?? "INR";

  if (!settings) {
    return {
      ...FREE,
      currency,
      formattedAmount: formatPaymentAmount(0, currency),
      reason: "No payment is configured for this tournament",
    };
  }

  if (settings.entryFee <= 0) {
    return {
      ...FREE,
      currency,
      formattedAmount: formatPaymentAmount(0, currency),
      reason: "Entry is free — no payment required",
    };
  }

  if (settings.provider === null) {
    return {
      ...FREE,
      currency,
      amount: settings.entryFee,
      formattedAmount: formatPaymentAmount(settings.entryFee, currency),
      reason: "No payment provider is configured for this tournament",
    };
  }

  const provider = getPaymentProvider(settings.provider);
  const base = {
    required: true,
    amount: settings.entryFee,
    currency,
    formattedAmount: formatPaymentAmount(settings.entryFee, currency),
    provider: provider.id,
    method: provider.method,
    requiresProofUpload: provider.capabilities.requiresProofUpload,
  };

  // A hosted-checkout provider collects money through the gateway account, not
  // through an organizer-uploaded QR / UPI id, so it needs no
  // organization_payment_methods row to be "ready". Manual providers keep the
  // exact rules they had.
  if (provider.method === "gateway") {
    return {
      ...base,
      ready: true,
      reason: `${base.formattedAmount} due via ${provider.label} secure checkout`,
    };
  }

  const method = input.method;
  if (!method || !method.active) {
    return {
      ...base,
      ready: false,
      reason: "The organizer has not activated a payment configuration yet",
    };
  }
  if (method.provider !== provider.id) {
    return {
      ...base,
      ready: false,
      reason: "The active payment configuration does not match the tournament provider",
    };
  }
  if (provider.capabilities.requiresQrImage && !method.qrImagePath && !method.upiId) {
    return { ...base, ready: false, reason: "The organizer's payment details are incomplete" };
  }

  return {
    ...base,
    ready: true,
    reason: `${base.formattedAmount} due via ${provider.label}`,
  };
}

/** Convenience predicate for routing decisions. */
export function shouldCollectPayment(input: PaymentRequirementInput): boolean {
  const requirement = resolvePaymentRequirement(input);
  return requirement.required && requirement.ready;
}
