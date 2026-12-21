// Cashfree Phase 2 — structured provider errors.
//
// Every failure mode named in the phase brief maps onto one of the codes below.
// Messages are safe to surface: credentials, authorization headers and raw
// provider payloads are never embedded, and `redactSensitive` is applied to
// anything that is kept for diagnostics.

import { CASHFREE_SENSITIVE_HEADERS } from "./config";

export type CashfreeErrorCode =
  | "missing_configuration"
  | "invalid_credentials"
  | "invalid_amount"
  | "invalid_customer"
  | "invalid_return_url"
  | "duplicate_order"
  | "invalid_order"
  | "timeout"
  | "network_error"
  | "malformed_response"
  | "provider_error"
  | "unexpected_status";

/** Codes that describe a caller/configuration problem rather than the provider. */
export const CASHFREE_CLIENT_ERROR_CODES: readonly CashfreeErrorCode[] = Object.freeze([
  "missing_configuration",
  "invalid_amount",
  "invalid_customer",
  "invalid_return_url",
]);

export class CashfreeError extends Error {
  readonly code: CashfreeErrorCode;
  /** HTTP status when the failure came from a Cashfree response. */
  readonly status: number | null;
  /** Cashfree's own error code, when it supplied one. */
  readonly providerCode: string | null;
  /** Non-sensitive diagnostic details. Never contains credentials. */
  readonly details: readonly string[];

  constructor(
    code: CashfreeErrorCode,
    message: string,
    options: {
      status?: number | null;
      providerCode?: string | null;
      details?: readonly string[];
    } = {},
  ) {
    super(message);
    this.name = "CashfreeError";
    this.code = code;
    this.status = options.status ?? null;
    this.providerCode = options.providerCode ?? null;
    this.details = Object.freeze([...(options.details ?? [])].map(redactSensitive));
  }

  /** Participant-safe representation. No stack, no payload, no credential. */
  toSafeJSON(): { code: CashfreeErrorCode; message: string; status: number | null } {
    return { code: this.code, message: redactSensitive(this.message), status: this.status };
  }
}

const SECRET_LIKE = /\b(cfsk|cf_|TEST|sk)[A-Za-z0-9_-]{16,}\b/g;

/**
 * Removes credential-shaped substrings and any `header: value` pair whose header
 * is one of the sensitive Cashfree headers.
 */
export function redactSensitive(value: string): string {
  let out = value.replace(SECRET_LIKE, "[redacted]");
  for (const header of CASHFREE_SENSITIVE_HEADERS) {
    out = out.replace(new RegExp(`${header}\\s*[:=]\\s*\\S+`, "gi"), `${header}: [redacted]`);
  }
  return out;
}

/**
 * Recursively strips sensitive keys from a value destined for a log or a payment
 * event payload. Used for every persisted provider interaction.
 */
export function redactPayload(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (typeof value === "string") return redactSensitive(value);
  if (Array.isArray(value)) return value.map((item) => redactPayload(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const lower = key.toLowerCase();
      if (
        CASHFREE_SENSITIVE_HEADERS.includes(lower) ||
        lower.includes("secret") ||
        lower.includes("token") ||
        lower === "x-client-id"
      ) {
        out[key] = "[redacted]";
        continue;
      }
      out[key] = redactPayload(item, depth + 1);
    }
    return out;
  }
  return value;
}
