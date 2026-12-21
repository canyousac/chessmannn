// Cashfree Phase 1 — the payment *gateway* contract (ADR-0028 §3 extension).
//
// Pure TypeScript: no React, no Supabase, no HTTP client, no provider SDK.
// This module declares WHAT a hosted-checkout provider must be able to do so
// the existing payment engine can represent it. It deliberately contains no
// Cashfree API calls and registers no Cashfree driver: Phase 1 is contract and
// schema preparation only.
//
// Relationship to the existing architecture:
//
//   Existing payment engine  ->  existing provider registry (providers.ts)
//                                        |
//                                        +-- capabilities  (DECLARED / RESERVED)
//                                        +-- available     (ENABLED at runtime)
//                                        +-- gateway driver (this module)
//
// `available` in the registry stays the single runtime switch. A provider is
// only usable when it is BOTH available in the registry AND has a driver
// registered here, so a driver landing in a later phase cannot silently switch
// a reserved provider on.

import { getPaymentProvider, isPaymentProviderAvailable } from "./providers";
import { PaymentConfigError, type PaymentProviderId, type PaymentStatus } from "./types";

/**
 * Server-resolved order request. Every money-bearing field is derived from the
 * registration and the tournament payment settings — never from the client.
 * See `public_submit_payment_proof` / `tournament_payment_settings` for the
 * existing server-side amount resolution this mirrors.
 */
export interface GatewayOrderRequest {
  /** Chess Manager payment row id (`registration_payments.id`). */
  paymentId: string;
  /** The registration the money belongs to. */
  registrationId: string;
  organizationId: string;
  tournamentId: string | null;
  /** Chess Manager-issued, provider-facing order id. Unique per attempt. */
  orderId: string;
  /** Decimal major units, resolved server-side. */
  amount: number;
  /** ISO-4217 alphabetic, uppercase. */
  currency: string;
  /** Replay guard for order creation. Unique per attempt. */
  idempotencyKey: string;
  /** Where the provider returns the payer after checkout. */
  returnUrl: string;
  /**
   * Server-to-server callback the provider must notify. Optional: when it is
   * absent the provider falls back to the webhook URL configured in its own
   * dashboard.
   */
  notifyUrl?: string | null;
  /** 1 for the first attempt, incremented per retry. */
  attempt: number;
}

/** What the app needs in order to hand the payer over to hosted checkout. */
export interface GatewayOrderResult {
  /** The provider's own order identifier. */
  providerOrderId: string;
  /** Session/token the checkout is opened with, when the provider issues one. */
  paymentSessionId: string | null;
  /** Hosted checkout URL, when the provider issues one. */
  checkoutUrl: string | null;
  /** Raw provider status string, stored for support/debugging. */
  providerStatus: string | null;
}

/** A provider-reported payment outcome, already normalised. */
export interface GatewayPaymentSnapshot {
  providerOrderId: string;
  providerPaymentId: string | null;
  /** Raw provider status string. */
  providerStatus: string;
  /** Normalised outcome; maps onto the existing payment state machine. */
  outcome: GatewayOutcome;
  /** Amount the provider says was captured, for server-side comparison. */
  amount: number | null;
  currency: string | null;
  paidAt: string | null;
  failureReason: string | null;
}

/**
 * Normalised gateway outcomes. Intentionally NOT new `payment_status` enum
 * values: the existing four-state machine already covers the lifecycle (see
 * `gatewayOutcomeToPaymentStatus`).
 */
export type GatewayOutcome = "created" | "pending" | "paid" | "failed" | "cancelled";

export const GATEWAY_OUTCOMES: readonly GatewayOutcome[] = Object.freeze([
  "created",
  "pending",
  "paid",
  "failed",
  "cancelled",
]);

export function isGatewayOutcome(value: unknown): value is GatewayOutcome {
  return typeof value === "string" && (GATEWAY_OUTCOMES as readonly string[]).includes(value);
}

/**
 * The gateway lifecycle expressed in the EXISTING payment statuses:
 *
 *   created / pending  -> `pending_verification` (money in flight, no human)
 *   paid               -> `approved`             (terminal, idempotent)
 *   failed / cancelled -> `rejected`             (a retry is already legal via
 *                                                 the `resubmit` transition)
 *
 * No enum migration and no state-machine change is required for Cashfree.
 */
export function gatewayOutcomeToPaymentStatus(outcome: GatewayOutcome): PaymentStatus {
  switch (outcome) {
    case "paid":
      return "approved";
    case "failed":
    case "cancelled":
      return "rejected";
    case "created":
    case "pending":
      return "pending_verification";
  }
}

/** A verified webhook, ready to be persisted into `registration_payment_events`. */
export interface GatewayWebhookEvent {
  provider: PaymentProviderId;
  /** Provider-issued event id; the webhook idempotency key. */
  providerEventId: string;
  eventType: string;
  /** Provider order id the event refers to, when present. */
  providerOrderId: string | null;
  providerPaymentId: string | null;
  outcome: GatewayOutcome | null;
  receivedAt: string;
}

export interface GatewayWebhookVerification {
  valid: boolean;
  /** Present only when `valid` is true. */
  event: GatewayWebhookEvent | null;
  reason: string | null;
}

/**
 * Phase 8.3 — the refund contract now lives in `./refundProvider.ts`, so the
 * refund domain and the future organizer workflow can depend on it without
 * pulling in the whole gateway module. Re-exported here for callers that
 * already import from `@/lib/payment/gateway`.
 */
import type { ProviderRefundRequest, ProviderRefundResult } from "./refundProvider";

export type {
  ProviderRefundError,
  ProviderRefundErrorCode,
  ProviderRefundOutcome,
  ProviderRefundRequest,
  ProviderRefundResult,
} from "./refundProvider";

/**
 * What a hosted-checkout provider driver must implement. Server-side only:
 * a driver reads its credentials from `process.env` inside its own methods and
 * is never imported by browser code.
 *
 * `refund` stays OPTIONAL: a gateway driver may ship before its refund path
 * exists, and `capabilities.supportsRefunds` in the provider registry is the
 * flag callers check first.
 */
export interface PaymentGatewayDriver {
  readonly provider: PaymentProviderId;
  createOrder(request: GatewayOrderRequest): Promise<GatewayOrderResult>;
  getPaymentStatus(providerOrderId: string): Promise<GatewayPaymentSnapshot>;
  verifyWebhook(input: {
    rawBody: string;
    headers: Readonly<Record<string, string>>;
  }): Promise<GatewayWebhookVerification>;
  refund?(request: ProviderRefundRequest): Promise<ProviderRefundResult>;
}

// ---------------------------------------------------------------------------
// Driver registry — intentionally empty in Phase 1.
// ---------------------------------------------------------------------------

const drivers = new Map<PaymentProviderId, PaymentGatewayDriver>();

/**
 * Registration is additive and idempotent per provider. A driver may only be
 * registered for a provider whose registry entry settles through `gateway`.
 */
export function registerPaymentGatewayDriver(driver: PaymentGatewayDriver): void {
  const entry = getPaymentProvider(driver.provider);
  if (entry.method !== "gateway") {
    throw new PaymentConfigError(`Provider "${entry.label}" does not settle through a gateway`, [
      `provider "${driver.provider}" has method "${entry.method}"`,
    ]);
  }
  drivers.set(driver.provider, driver);
}

export function hasPaymentGatewayDriver(id: PaymentProviderId): boolean {
  return drivers.has(id);
}

/** Registered drivers, for diagnostics and tests. */
export function listPaymentGatewayDrivers(): readonly PaymentProviderId[] {
  return Object.freeze([...drivers.keys()]);
}

/**
 * A gateway is usable only when the registry says the provider is available
 * AND a driver exists. Both conditions are required, which is what keeps
 * DECLARED / RESERVED separate from ENABLED / AVAILABLE.
 */
export function isPaymentGatewayEnabled(id: PaymentProviderId): boolean {
  return isPaymentProviderAvailable(id) && hasPaymentGatewayDriver(id);
}

/** Lookup used by every future gateway write path. Throws when not enabled. */
export function requirePaymentGatewayDriver(id: PaymentProviderId): PaymentGatewayDriver {
  const entry = getPaymentProvider(id);
  const driver = drivers.get(id);
  if (!entry.available || !driver) {
    throw new PaymentConfigError(`Payment gateway "${entry.label}" is not enabled`, [
      `provider "${id}" available=${String(entry.available)}`,
      `driver registered=${String(Boolean(driver))}`,
    ]);
  }
  return driver;
}

/**
 * Registered driver WITHOUT the availability requirement, or `null`.
 *
 * Phase 5 uses this for the sandbox-gated Cashfree path: the registry entry
 * stays `available: false` (Cashfree is not globally enabled), while an
 * explicitly opted-in sandbox deployment can still reach its driver. Every
 * caller must gate on its own environment flag first — this function performs
 * no enablement decision of its own.
 */
export function getPaymentGatewayDriver(id: PaymentProviderId): PaymentGatewayDriver | null {
  return drivers.get(id) ?? null;
}

/** Test/teardown helper. Never called by application code. */
export function resetPaymentGatewayDrivers(): void {
  drivers.clear();
}

// ---------------------------------------------------------------------------
// Identifier helpers (deterministic, no I/O)
// ---------------------------------------------------------------------------

/** Max length mirrored by the SQL check constraints on the gateway columns. */
export const GATEWAY_REFERENCE_MAX_LENGTH = 128;

/**
 * The Chess Manager-issued, provider-facing order id for one attempt.
 * Deterministic: the same payment + attempt always yields the same id, so a
 * retried order-creation call cannot create a second provider order.
 */
export function buildGatewayOrderId(paymentId: string, attempt: number): string {
  if (!paymentId) throw new PaymentConfigError("A payment id is required for a gateway order id");
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new PaymentConfigError("A gateway attempt number must be a positive integer");
  }
  const id = `cm_${paymentId.replace(/-/g, "")}_a${attempt}`;
  if (id.length > GATEWAY_REFERENCE_MAX_LENGTH) {
    throw new PaymentConfigError("Generated gateway order id exceeds the stored length");
  }
  return id;
}

/** Order-creation idempotency key. Same shape rule as the order id. */
export function buildGatewayIdempotencyKey(paymentId: string, attempt: number): string {
  return `${buildGatewayOrderId(paymentId, attempt)}_order`;
}

export function isGatewayReference(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= GATEWAY_REFERENCE_MAX_LENGTH
  );
}
