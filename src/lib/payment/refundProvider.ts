// Phase 8.3 — the provider-neutral refund contract.
//
// Pure TypeScript: no HTTP, no Supabase, no Cashfree import. This module is the
// boundary between the refund DOMAIN (`./refund.ts`, Phase 8.1) and a provider
// ADAPTER (`./cashfree/refund.ts`, this phase):
//
//   refund domain  ->  provider registry (./providers.ts)
//                  ->  provider refund contract (this file)
//                  ->  Cashfree adapter (./cashfree/refund.ts)
//                  ->  Cashfree API
//
// Design decisions (see the Phase 8.3 report):
//
//  * Refund capability is a REGISTRY CAPABILITY plus an OPTIONAL driver method,
//    not a mandatory member of `PaymentGatewayDriver`. Manual providers
//    (`qr_upi`) must never be forced to implement gateway refund behaviour, and
//    a gateway driver that ships before its refund path is still valid.
//  * The adapter receives a clean provider request. Database row types
//    (`registration_payments`, `registration_payment_refunds`) are never passed
//    down here.
//  * The adapter NEVER throws for a provider failure: every outcome, including
//    a timeout, is a normalized result. A thrown error would force the future
//    server workflow to guess whether money moved.

import { getPaymentProvider } from "./providers";
import type { PaymentMethod, PaymentProviderId } from "./types";

/* -------------------------------------------------------------------------- */
/* Request                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * One refund attempt, expressed provider-neutrally.
 *
 * `amount` is in INTEGER MINOR UNITS (paise), exactly as the Phase 8.1 domain
 * validated it. Conversion to whatever the provider's API expects happens at
 * the adapter boundary and nowhere else.
 */
export interface ProviderRefundRequest {
  /** Which provider must execute this refund. */
  provider: PaymentProviderId;
  /** How the original payment settled. Only `gateway` may be executed. */
  method: PaymentMethod;
  /**
   * The PROVIDER-SIDE reference the refund API needs (for Cashfree: the
   * Cashfree `order_id`, i.e. `registration_payments.provider_order_id`).
   * Never an internal UUID.
   */
  providerOrderId: string;
  /** Provider-side payment reference, when the provider reported one. */
  providerPaymentId?: string | null;
  /** Internal refund row id (`registration_payment_refunds.id`), for tracing. */
  refundId: string;
  /** Integer minor units (paise). Already validated by the refund domain. */
  amount: number;
  /** ISO-4217 alphabetic code. */
  currency: string;
  /**
   * The ALREADY generated Phase 8.1 key (`cm_<paymentId>_r<attempt>`). The
   * adapter must pass it through unchanged and must never mint its own.
   */
  idempotencyKey: string;
  /** Optional, non-sensitive note forwarded when the provider supports one. */
  reason?: string | null;
}

/* -------------------------------------------------------------------------- */
/* Result                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Normalized refund outcomes.
 *
 *   succeeded  — the provider says the refund settled. Terminal.
 *   processing — the provider ACCEPTED the request; money has not landed yet.
 *   failed     — the provider refused. Terminal for this attempt.
 *   unknown    — the request may or may not have reached the provider (timeout,
 *                network loss, unparseable reply). NOT a failure: the caller
 *                must reconcile, never re-issue under a different key.
 *
 * An accepted HTTP request alone is never `succeeded`.
 */
export type ProviderRefundOutcome = "succeeded" | "processing" | "failed" | "unknown";

/** Outcomes after which no further money movement is expected. */
export const TERMINAL_PROVIDER_REFUND_OUTCOMES: readonly ProviderRefundOutcome[] = Object.freeze([
  "succeeded",
  "failed",
]);

export function isTerminalProviderRefundOutcome(outcome: ProviderRefundOutcome): boolean {
  return TERMINAL_PROVIDER_REFUND_OUTCOMES.includes(outcome);
}

/**
 * Provider-neutral refund error vocabulary. Deliberately small — the
 * application layer must never parse provider strings to learn what happened.
 *
 *   invalid_request      — the request itself is unusable (bad reference,
 *                          manual payment routed at a gateway adapter, ...)
 *   authentication_error — credentials rejected, or the server is not
 *                          configured for this provider at all
 *   not_refundable       — the provider will not refund this payment
 *   amount_mismatch      — amount or currency refused by the provider
 *   duplicate_refund     — the idempotency key / refund id already exists
 *   provider_unavailable — 5xx, timeout, network loss
 *   unknown_error        — anything else, normalized rather than leaked
 */
export type ProviderRefundErrorCode =
  | "invalid_request"
  | "authentication_error"
  | "not_refundable"
  | "amount_mismatch"
  | "duplicate_refund"
  | "provider_unavailable"
  | "unknown_error";

export interface ProviderRefundError {
  code: ProviderRefundErrorCode;
  /** Safe, human-readable message. Never a credential or a raw payload. */
  message: string;
  /** The provider's own error code, when it supplied a safe one. */
  providerCode: string | null;
  /** HTTP status when the failure came from a provider response. */
  httpStatus: number | null;
  /** True when the same request may safely be retried with the SAME key. */
  retryable: boolean;
}

/**
 * Normalized provider answer. No raw provider payload is carried: the
 * application and UI layers see only these fields.
 */
export interface ProviderRefundResult {
  provider: PaymentProviderId;
  outcome: ProviderRefundOutcome;
  /** The provider's refund identifier, when it issued one. */
  providerRefundId: string | null;
  /** Raw provider status string, kept for support/debugging only. */
  providerStatus: string | null;
  /** The key that was sent, echoed back unchanged. */
  idempotencyKey: string;
  /** Present for `failed` and (usually) `unknown`; null otherwise. */
  error: ProviderRefundError | null;
}

/** A provider driver able to execute refunds. Optional by design. */
export interface ProviderRefundExecutor {
  readonly provider: PaymentProviderId;
  refund(request: ProviderRefundRequest): Promise<ProviderRefundResult>;
}

export function supportsProviderRefunds(value: unknown): value is ProviderRefundExecutor {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { refund?: unknown }).refund === "function"
  );
}

/* -------------------------------------------------------------------------- */
/* Registry capability                                                         */
/* -------------------------------------------------------------------------- */

/**
 * "Can this provider refund at all?" — answerable without importing any
 * provider-specific module, which is what lets the future server workflow stay
 * Cashfree-agnostic.
 */
export function providerSupportsRefunds(id: PaymentProviderId): boolean {
  return getPaymentProvider(id).capabilities.supportsRefunds;
}

/* -------------------------------------------------------------------------- */
/* Helpers used by every adapter                                               */
/* -------------------------------------------------------------------------- */

export function providerRefundError(
  code: ProviderRefundErrorCode,
  message: string,
  options: {
    providerCode?: string | null;
    httpStatus?: number | null;
    retryable?: boolean;
  } = {},
): ProviderRefundError {
  return {
    code,
    message,
    providerCode: options.providerCode ?? null,
    httpStatus: options.httpStatus ?? null,
    retryable: options.retryable ?? false,
  };
}

export function failedProviderRefund(
  provider: PaymentProviderId,
  idempotencyKey: string,
  error: ProviderRefundError,
  providerStatus: string | null = null,
): ProviderRefundResult {
  return {
    provider,
    outcome: "failed",
    providerRefundId: null,
    providerStatus,
    idempotencyKey,
    error,
  };
}

/**
 * The lost-response result: the request may have been executed. The caller must
 * reconcile against the provider later, reusing the SAME idempotency key.
 */
export function unknownProviderRefund(
  provider: PaymentProviderId,
  idempotencyKey: string,
  error: ProviderRefundError,
): ProviderRefundResult {
  return {
    provider,
    outcome: "unknown",
    providerRefundId: null,
    providerStatus: null,
    idempotencyKey,
    error,
  };
}
