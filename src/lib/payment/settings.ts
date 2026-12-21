// Phase 3.1 — validation and normalisation of payment settings (ADR-0028 §4).
//
// Both the organizer write path and the public read path run these functions:
// client-side validation is never trusted, and the SQL check constraints are a
// backstop rather than the specification.

import { assertPaymentProviderAvailable, isPaymentProviderId } from "./providers";
import { isPaymentProviderSelectable, type PaymentProviderSelectionContext } from "./selection";
import {
  DEFAULT_PAYMENT_CURRENCY,
  MAX_ENTRY_FEE,
  PaymentConfigError,
  type OrganizationPaymentMethodConfig,
  type TournamentPaymentSettings,
} from "./types";

/** `handle@bank` — deliberately permissive, UPI handles vary by PSP. */
const UPI_ID_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{1,62})@[a-z]{2,32}$/i;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

function trimOrNull(value: string | null | undefined, max: number, label: string): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > max)
    throw new PaymentConfigError(`${label} must be ${max} characters or fewer`);
  return trimmed;
}

export function isUpiId(value: string): boolean {
  return UPI_ID_PATTERN.test(value.trim());
}

/** Normalises a UPI ID to lowercase, or throws when it is not a UPI handle. */
export function normalizeUpiId(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (!isUpiId(trimmed)) throw new PaymentConfigError(`"${value}" is not a valid UPI ID`);
  return trimmed;
}

export interface OrganizationPaymentMethodInput {
  organizationName: string;
  provider: string;
  qrImagePath?: string | null;
  upiId?: string | null;
  accountHolderName?: string | null;
  instructions?: string | null;
  active?: boolean;
}

/**
 * Validates an organization payment configuration and returns the normalised
 * row shape. Collects every issue so the UI can show them all at once.
 */
export function validateOrganizationPaymentMethod(
  input: OrganizationPaymentMethodInput,
): OrganizationPaymentMethodConfig {
  const issues: string[] = [];

  const organizationName = input.organizationName.trim();
  if (organizationName === "") issues.push("Organization name is required");
  if (organizationName.length > 160)
    issues.push("Organization name must be 160 characters or fewer");

  if (!isPaymentProviderId(input.provider)) {
    throw new PaymentConfigError(`Unknown payment provider "${input.provider}"`, [
      ...issues,
      `unknown provider "${input.provider}"`,
    ]);
  }
  const provider = assertPaymentProviderAvailable(input.provider);

  let qrImagePath: string | null = null;
  let upiId: string | null = null;
  let accountHolderName: string | null = null;
  let instructions: string | null = null;

  try {
    qrImagePath = trimOrNull(input.qrImagePath, 512, "QR image path");
    accountHolderName = trimOrNull(input.accountHolderName, 120, "Account holder name");
    instructions = trimOrNull(input.instructions, 2000, "Payment instructions");
  } catch (error) {
    issues.push(error instanceof Error ? error.message : String(error));
  }

  const rawUpi = trimOrNull(input.upiId, 120, "UPI ID");
  if (rawUpi !== null) {
    if (isUpiId(rawUpi)) upiId = rawUpi.toLowerCase();
    else issues.push(`"${rawUpi}" is not a valid UPI ID`);
  }

  // A QR provider is useless without something for the payer to act on.
  if (provider.capabilities.requiresQrImage && qrImagePath === null && upiId === null) {
    issues.push("Provide a UPI QR image or a UPI ID");
  }

  if (issues.length > 0) {
    throw new PaymentConfigError(issues[0]!, issues);
  }

  return {
    organizationName,
    provider: provider.id,
    method: provider.method,
    qrImagePath,
    upiId,
    accountHolderName,
    instructions,
    active: input.active ?? true,
  };
}

export interface TournamentPaymentSettingsInput {
  provider?: string | null;
  entryFee?: number | string | null;
  currency?: string | null;
  customInstructions?: string | null;
  allowFreeRegistration?: boolean;
}

function parseFee(value: number | string | null | undefined, issues: string[]): number {
  if (value === null || value === undefined || value === "") return 0;
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    issues.push("Entry fee must be a number");
    return 0;
  }
  if (numeric < 0) issues.push("Entry fee cannot be negative");
  if (numeric > MAX_ENTRY_FEE) issues.push(`Entry fee cannot exceed ${MAX_ENTRY_FEE}`);
  const rounded = Math.round(numeric * 100) / 100;
  if (rounded !== numeric) issues.push("Entry fee supports at most two decimal places");
  return rounded;
}

/**
 * Validates the per-tournament money settings and returns the row shape.
 *
 * `selection` carries the server-resolved Cashfree Sandbox checkout gate. With
 * no selection context (the default) behaviour is exactly as before: only
 * registry-available providers pass.
 */
export function validateTournamentPaymentSettings(
  input: TournamentPaymentSettingsInput,
  selection: PaymentProviderSelectionContext = {},
): TournamentPaymentSettings {
  const issues: string[] = [];
  const entryFee = parseFee(input.entryFee, issues);

  let provider: TournamentPaymentSettings["provider"] = null;
  if (input.provider !== null && input.provider !== undefined && input.provider !== "") {
    if (!isPaymentProviderId(input.provider)) {
      issues.push(`Unknown payment provider "${input.provider}"`);
    } else if (!isPaymentProviderSelectable(input.provider, selection)) {
      issues.push(`Payment provider "${input.provider}" is reserved for a later phase`);
    } else {
      provider = input.provider;
    }
  }

  const currency = (input.currency ?? DEFAULT_PAYMENT_CURRENCY).trim().toUpperCase();
  if (!CURRENCY_PATTERN.test(currency)) issues.push("Currency must be a 3-letter ISO code");

  let customInstructions: string | null = null;
  try {
    customInstructions = trimOrNull(input.customInstructions, 2000, "Custom instructions");
  } catch (error) {
    issues.push(error instanceof Error ? error.message : String(error));
  }

  const allowFreeRegistration = input.allowFreeRegistration ?? entryFee === 0;

  // A paid tournament must say how it is paid.
  if (entryFee > 0 && provider === null) {
    issues.push("A paid tournament needs a payment provider");
  }

  if (issues.length > 0) throw new PaymentConfigError(issues[0]!, issues);

  return { provider, entryFee, currency, customInstructions, allowFreeRegistration };
}

/** Formats an amount for display without pulling in a currency library. */
export function formatPaymentAmount(amount: number, currency: string): string {
  const fixed = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return currency.toUpperCase() === "INR" ? `₹${fixed}` : `${currency.toUpperCase()} ${fixed}`;
}
