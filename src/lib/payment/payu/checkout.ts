// Phase 9.2 — PayU Hosted Checkout payload construction (pure, server-side).
//
// Builds the form fields the browser POSTs to PayU. The hash comes from the
// Phase 9.1 utility; the salt is an input here and never part of the output.

import { PaymentConfigError } from "../types";
import { payuPaymentEndpoint, type PayuConfig } from "./config";
import { generatePayuRequestHash } from "./hash";

/** PayU's documented `txnid` limit. */
export const PAYU_TXNID_MAX_LENGTH = 25;

/**
 * Deterministic, PayU-safe transaction id for one payment attempt:
 * `CM` + first 20 hex chars of the payment uuid + `A` + attempt.
 * Same payment + attempt always yields the same id (≤ 25 chars, alphanumeric),
 * so a double click or refresh re-uses the same PayU transaction.
 */
export function buildPayuTxnId(paymentId: string, attempt: number): string {
  const hex = (paymentId ?? "").replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) {
    throw new PaymentConfigError("A valid payment id is required for a PayU transaction id");
  }
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > 999) {
    throw new PaymentConfigError("A PayU attempt number must be between 1 and 999");
  }
  const id = `CM${hex.slice(0, 20)}A${attempt}`;
  if (id.length > PAYU_TXNID_MAX_LENGTH) {
    throw new PaymentConfigError("Generated PayU transaction id is too long");
  }
  return id;
}

/** PayU expects a plain two-decimal amount string. */
export function formatPayuAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new PaymentConfigError("A positive payable amount is required");
  }
  return amount.toFixed(2);
}

/** Strips characters PayU rejects in free-text fields (notably `|`, which breaks hashing). */
export function sanitizePayuText(value: string, max = 100): string {
  return value
    .replace(/[|<>"'`\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export interface PayuCheckoutInput {
  txnid: string;
  amount: number;
  currency: string;
  productinfo: string;
  firstname: string;
  email: string;
  phone: string | null;
  returnUrl: string;
}

/** Exactly what the browser receives. No salt, no server config. */
export interface PayuCheckoutPayload {
  actionUrl: string;
  fields: Readonly<Record<string, string>>;
}

export function buildPayuCheckoutPayload(
  config: PayuConfig,
  input: PayuCheckoutInput,
): PayuCheckoutPayload {
  if (input.currency.toUpperCase() !== "INR") {
    throw new PaymentConfigError("PayU checkout supports INR only");
  }
  const firstname = sanitizePayuText(input.firstname, 60);
  const email = input.email.trim();
  if (!firstname) throw new PaymentConfigError("A payer name is required for PayU");
  if (!/^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/.test(email)) {
    throw new PaymentConfigError("A valid payer email is required for PayU");
  }
  const hashFields = {
    key: config.key,
    txnid: input.txnid,
    amount: formatPayuAmount(input.amount),
    productinfo: sanitizePayuText(input.productinfo) || "Entry fee",
    firstname,
    email,
  };
  const phone = (input.phone ?? "").replace(/[^0-9]/g, "").slice(-10);
  const fields: Record<string, string> = {
    ...hashFields,
    surl: input.returnUrl,
    furl: input.returnUrl,
    hash: generatePayuRequestHash(hashFields, config.salt),
  };
  if (phone) fields["phone"] = phone;
  return { actionUrl: payuPaymentEndpoint(config), fields: Object.freeze(fields) };
}
