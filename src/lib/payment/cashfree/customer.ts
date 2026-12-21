// Cashfree Phase 2 — customer detail validation/normalization.
//
// Values come from the SERVER-side registration row only. Nothing here accepts
// or merges client-supplied identity: the caller reads the registration and
// passes it straight in, so a browser cannot overwrite the payer identity.

import { CashfreeError } from "./errors";

export interface GatewayCustomerInput {
  /** Stable, non-PII customer reference (the registration id). */
  customerId: string;
  name: string | null | undefined;
  email: string | null | undefined;
  phone: string | null | undefined;
}

export interface CashfreeCustomerDetails {
  customer_id: string;
  customer_name: string;
  /**
   * Optional in the Cashfree Orders API (only `customer_id` and
   * `customer_phone` are required), so it is omitted when the registration
   * carries no email rather than blocking checkout.
   */
  customer_email?: string;
  customer_phone: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Digits-only phone. Cashfree expects a 10-digit Indian number or E.164 digits. */
export function normalizeCashfreePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  if (digits.length === 10) return digits;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function normalizeCashfreeName(raw: string | null | undefined): string | null {
  const name = (raw ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2) return null;
  return name.slice(0, 100);
}

export function normalizeCashfreeEmail(raw: string | null | undefined): string | null {
  const email = (raw ?? "").trim().toLowerCase();
  return EMAIL.test(email) && email.length <= 254 ? email : null;
}

/**
 * Builds Cashfree's `customer_details`. Throws `invalid_customer` when the
 * registration does not carry what Cashfree requires, so an order is never
 * created with invented contact information.
 */
export function buildCashfreeCustomerDetails(input: GatewayCustomerInput): CashfreeCustomerDetails {
  const problems: string[] = [];

  const customerId = (input.customerId ?? "").replace(/[^A-Za-z0-9_-]/g, "");
  if (customerId.length === 0) problems.push("customer reference is missing");

  const name = normalizeCashfreeName(input.name);
  if (!name) problems.push("registration name is missing or too short");

  // Email is optional for Cashfree. It is only rejected when the registration
  // supplied something that is not a usable address — never when it is absent.
  const rawEmail = (input.email ?? "").trim();
  const email = normalizeCashfreeEmail(input.email);
  if (rawEmail !== "" && !email) problems.push("registration email is invalid");

  const phone = normalizeCashfreePhone(input.phone);
  if (!phone) problems.push("registration phone is missing or invalid");

  if (problems.length > 0 || !name || !phone) {
    throw new CashfreeError(
      "invalid_customer",
      "The registration does not carry the customer details Cashfree requires.",
      { details: problems },
    );
  }

  return {
    customer_id: customerId.slice(0, 50),
    customer_name: name,
    ...(email ? { customer_email: email } : {}),
    customer_phone: phone,
  };
}
