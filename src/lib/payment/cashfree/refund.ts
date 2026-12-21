// Phase 8.3 — Cashfree refund adapter (pure parts).
//
// Everything in this module is deterministic: request-body construction,
// amount serialization, status mapping and error normalization. The single HTTP
// call lives on the EXISTING driver (`./driver.ts` -> `CashfreeGatewayDriver.refund`)
// so the refund path reuses the existing authentication, API version, timeout,
// base-URL resolution and endpoint safety without a second Cashfree client.
//
// Endpoint (current official contract, API version from `CASHFREE_API_VERSION`):
//
//   POST {base}/orders/{order_id}/refunds
//   body: { refund_amount, refund_id, refund_note?, refund_speed? }
//
// PROVIDER REFERENCE: Cashfree refunds are addressed by the Cashfree ORDER id
// (`registration_payments.provider_order_id`), never by an internal UUID.
//
// IDEMPOTENCY: Cashfree treats `refund_id` as unique per order and rejects a
// duplicate, which is exactly the replay guard we need. The Phase 8.1 key
// (`cm_<paymentId>_r<attempt>`) is used verbatim as `refund_id` AND echoed in
// the `x-idempotency-key` header. The adapter never mints a key of its own.
//
// MONEY: the domain works in integer minor units (paise); Cashfree expects
// decimal MAJOR units. The conversion below is integer-only — the major part and
// the minor part are computed with `Math.trunc` / `%` and joined as a string,
// so no floating-point rounding is ever performed on the amount.

import {
  failedProviderRefund,
  providerRefundError,
  type ProviderRefundError,
  type ProviderRefundOutcome,
  type ProviderRefundRequest,
  type ProviderRefundResult,
} from "../refundProvider";
import { CashfreeError } from "./errors";

/** Cashfree accepts `A-Za-z0-9_-`, max 40 characters, for `refund_id`. */
const CASHFREE_REFUND_ID = /^[A-Za-z0-9_-]{3,40}$/;

/** Cashfree order ids follow the same shape used by order creation. */
const CASHFREE_ORDER_ID = /^[A-Za-z0-9_-]{3,50}$/;

/**
 * Currencies whose minor unit is 1/100 of the major unit. The conversion below
 * is only correct for these; anything else is refused rather than guessed.
 */
const TWO_DECIMAL_CURRENCIES: readonly string[] = Object.freeze([
  "INR",
  "USD",
  "EUR",
  "GBP",
  "SGD",
  "AED",
]);

export interface CashfreeRefundBody {
  refund_amount: number;
  refund_id: string;
  refund_note?: string;
  refund_speed: "STANDARD";
}

export interface CashfreeRefundResponse {
  cf_refund_id?: number | string;
  refund_id?: string;
  order_id?: string;
  refund_status?: string;
  refund_amount?: number | string;
  refund_currency?: string;
  message?: string;
  code?: string;
  type?: string;
}

/* -------------------------------------------------------------------------- */
/* Money                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Integer minor units -> decimal major units, without floating-point maths.
 * 150000 paise -> "1500.00", 1 paisa -> "0.01".
 */
export function minorUnitsToMajorString(minor: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new RangeError("A refund amount must be a non-negative integer in minor units");
  }
  const major = Math.trunc(minor / 100);
  const remainder = minor % 100;
  return `${major}.${remainder < 10 ? "0" : ""}${remainder}`;
}

export function isTwoDecimalCurrency(currency: string): boolean {
  return TWO_DECIMAL_CURRENCIES.includes(currency.trim().toUpperCase());
}

/* -------------------------------------------------------------------------- */
/* Request validation + body                                                   */
/* -------------------------------------------------------------------------- */

export type CashfreeRefundRejection =
  | "MANUAL_PAYMENT"
  | "WRONG_PROVIDER"
  | "INVALID_ORDER_REFERENCE"
  | "INVALID_IDEMPOTENCY_KEY"
  | "INVALID_AMOUNT"
  | "UNSUPPORTED_CURRENCY";

const REJECTION_MESSAGES: Readonly<Record<CashfreeRefundRejection, string>> = Object.freeze({
  MANUAL_PAYMENT:
    "This payment was collected manually and cannot be refunded through Cashfree. Record a manual refund instead.",
  WRONG_PROVIDER: "The Cashfree refund adapter can only refund Cashfree payments.",
  INVALID_ORDER_REFERENCE: "A valid Cashfree order reference is required to issue a refund.",
  INVALID_IDEMPOTENCY_KEY:
    "The refund idempotency key is not usable as a Cashfree refund id (max 40 characters, letters, digits, hyphen and underscore).",
  INVALID_AMOUNT: "A refund needs a positive amount in whole minor units.",
  UNSUPPORTED_CURRENCY: "This currency is not supported by the Cashfree refund adapter.",
});

/**
 * Defence in depth (Phase 8.3 §13): a manual `qr_upi` / `upi_qr` payment can
 * never reach the Cashfree API through this adapter, even if a future server
 * function routes one here by mistake.
 */
export function validateCashfreeRefundRequest(
  request: ProviderRefundRequest,
): CashfreeRefundRejection | null {
  if (request.method !== "gateway") return "MANUAL_PAYMENT";
  if (request.provider !== "cashfree") return "WRONG_PROVIDER";
  if (!CASHFREE_ORDER_ID.test((request.providerOrderId ?? "").trim())) {
    return "INVALID_ORDER_REFERENCE";
  }
  if (!CASHFREE_REFUND_ID.test((request.idempotencyKey ?? "").trim())) {
    return "INVALID_IDEMPOTENCY_KEY";
  }
  if (!Number.isSafeInteger(request.amount) || request.amount <= 0) return "INVALID_AMOUNT";
  if (!isTwoDecimalCurrency(request.currency)) return "UNSUPPORTED_CURRENCY";
  return null;
}

export function cashfreeRefundRejectionResult(
  request: ProviderRefundRequest,
  rejection: CashfreeRefundRejection,
): ProviderRefundResult {
  return failedProviderRefund(
    "cashfree",
    request.idempotencyKey,
    providerRefundError("invalid_request", REJECTION_MESSAGES[rejection], {
      providerCode: rejection,
    }),
  );
}

/** The exact JSON body sent to Cashfree. No credential, no internal UUID. */
export function buildCashfreeRefundBody(request: ProviderRefundRequest): CashfreeRefundBody {
  const note = (request.reason ?? "").trim();
  return {
    refund_amount: Number(minorUnitsToMajorString(request.amount)),
    refund_id: request.idempotencyKey,
    refund_speed: "STANDARD",
    ...(note ? { refund_note: note.slice(0, 100) } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* Status mapping                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Cashfree refund statuses -> normalized outcomes.
 *
 * Only an explicit SUCCESS is `succeeded`. PENDING / ONHOLD — and anything
 * unrecognised — map to `processing`, the safe non-terminal answer. An accepted
 * HTTP request on its own never means the money moved.
 */
export const CASHFREE_REFUND_STATUS_MAP: Readonly<Record<string, ProviderRefundOutcome>> =
  Object.freeze({
    SUCCESS: "succeeded",
    PENDING: "processing",
    ONHOLD: "processing",
    INITIATED: "processing",
    CANCELLED: "failed",
    FAILED: "failed",
  });

export function normalizeCashfreeRefundStatus(
  raw: string | null | undefined,
): ProviderRefundOutcome {
  if (!raw) return "processing";
  return CASHFREE_REFUND_STATUS_MAP[raw.trim().toUpperCase()] ?? "processing";
}

export function isKnownCashfreeRefundStatus(raw: string | null | undefined): boolean {
  return Boolean(raw && raw.trim().toUpperCase() in CASHFREE_REFUND_STATUS_MAP);
}

/** Normalizes a parsed Cashfree refund response into the neutral result. */
export function normalizeCashfreeRefundResponse(
  request: ProviderRefundRequest,
  parsed: CashfreeRefundResponse,
): ProviderRefundResult {
  const rawStatus =
    typeof parsed.refund_status === "string" ? parsed.refund_status.trim().toUpperCase() : null;
  const outcome = normalizeCashfreeRefundStatus(rawStatus);
  const providerRefundId =
    parsed.cf_refund_id != null
      ? String(parsed.cf_refund_id)
      : typeof parsed.refund_id === "string"
        ? parsed.refund_id
        : null;

  return {
    provider: "cashfree",
    outcome,
    providerRefundId,
    providerStatus: rawStatus,
    idempotencyKey: request.idempotencyKey,
    error:
      outcome === "failed"
        ? providerRefundError(
            "not_refundable",
            "Cashfree reported the refund did not go through.",
            {
              providerCode: rawStatus,
            },
          )
        : null,
  };
}

/* -------------------------------------------------------------------------- */
/* Error normalization                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Maps the EXISTING `CashfreeError` vocabulary (Phase 2) onto the neutral
 * refund error model. No new Cashfree error taxonomy is introduced.
 *
 * `timeout` / `network_error` / `malformed_response` are deliberately NOT
 * failures: the request may already have been executed, so they surface as an
 * `unknown` outcome for later reconciliation.
 */
export function normalizeCashfreeRefundError(error: CashfreeError): {
  outcome: Extract<ProviderRefundOutcome, "failed" | "unknown">;
  error: ProviderRefundError;
} {
  const status = error.status;
  const base = { providerCode: error.providerCode, httpStatus: status };
  const safeMessage = error.toSafeJSON().message;

  switch (error.code) {
    case "timeout":
    case "network_error":
      return {
        outcome: "unknown",
        error: providerRefundError(
          "provider_unavailable",
          "Cashfree did not answer in time. The refund may still have been accepted — reconcile it before trying again.",
          { ...base, retryable: true },
        ),
      };
    case "malformed_response":
      return {
        outcome: "unknown",
        error: providerRefundError(
          "unknown_error",
          "Cashfree returned an unreadable response. The refund outcome is unconfirmed.",
          { ...base, retryable: true },
        ),
      };
    case "missing_configuration":
    case "invalid_credentials":
      return {
        outcome: "failed",
        error: providerRefundError("authentication_error", safeMessage, base),
      };
    case "duplicate_order":
      return {
        outcome: "failed",
        error: providerRefundError(
          "duplicate_refund",
          "Cashfree already has a refund with this reference.",
          base,
        ),
      };
    case "invalid_amount":
      return {
        outcome: "failed",
        error: providerRefundError("amount_mismatch", safeMessage, base),
      };
    case "invalid_order":
      return {
        outcome: "failed",
        error: providerRefundError(
          "not_refundable",
          "Cashfree cannot refund this payment reference.",
          base,
        ),
      };
    case "provider_error":
      return status !== null && status >= 500
        ? {
            outcome: "unknown",
            error: providerRefundError(
              "provider_unavailable",
              "Cashfree is currently unavailable. The refund outcome is unconfirmed.",
              { ...base, retryable: true },
            ),
          }
        : {
            outcome: "failed",
            error: providerRefundError("not_refundable", safeMessage, base),
          };
    default:
      return {
        outcome: "failed",
        error: providerRefundError("unknown_error", safeMessage, base),
      };
  }
}

/** Convenience for the driver: any thrown value -> a normalized result. */
export function cashfreeRefundErrorResult(
  request: ProviderRefundRequest,
  thrown: unknown,
): ProviderRefundResult {
  const error =
    thrown instanceof CashfreeError
      ? thrown
      : new CashfreeError("provider_error", "The Cashfree refund request failed.");
  const normalized = normalizeCashfreeRefundError(error);
  return {
    provider: "cashfree",
    outcome: normalized.outcome,
    providerRefundId: null,
    providerStatus: null,
    idempotencyKey: request.idempotencyKey,
    error: normalized.error,
  };
}
