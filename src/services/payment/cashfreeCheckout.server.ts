// Cashfree Phase 5 — participant checkout orchestration (server-only).
//
// Server-only by filename (`*.server.ts` is blocked from client bundles). This
// module is the ONLY place where a participant action turns into a Cashfree
// order, and it reuses the Phase 1–4 pieces rather than adding a second payment
// architecture:
//
//   intent  -> public.gateway_prepare_payment_intent   (Phase 5 migration)
//   order   -> ensureCashfreeOrder                     (Phase 2 orchestration)
//   truth   -> driver.getPaymentStatus                 (Phase 2 driver)
//   settle  -> public.gateway_apply_payment_webhook    (Phase 3 atomic apply)
//
// GUARANTEES
//   * the browser supplies only the registration token; amount, currency,
//     provider, attempt number, order id and return URL are all server-derived;
//   * Cashfree stays `available: false` in the provider registry — this path is
//     reachable only when the deployment opted in with sandbox credentials
//     (`resolveCashfreeCheckoutGate`), and it refuses production outright;
//   * no credential ever leaves the server: the client receives a short-lived
//     payment session id and nothing else;
//   * settlement is never decided by the browser. The webhook is authoritative;
//     the reconciliation path below re-reads Cashfree's own API server-side and
//     applies the result through the SAME atomic database function.

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getPaymentGatewayDriver,
  registerPaymentGatewayDriver,
  type PaymentStatus,
} from "@/lib/payment";
import {
  CashfreeError,
  createCashfreeGatewayDriver,
  redactPayload,
  resolveCashfreeCheckoutGate,
  type CashfreeGatewayDriver,
} from "@/lib/payment/cashfree";
import type { RegistrationStatus } from "@/services/registration/registration.types";

import { ensureCashfreeOrder } from "./cashfreeGateway.server";
import { toAmount } from "./payment.repo";

/** Provider outcome of a reconciliation pass, mirroring the webhook results. */
export type CheckoutSyncResult =
  | "paid"
  | "pending"
  | "failed"
  | "duplicate"
  | "already_paid"
  | "stale_ignored"
  | "unknown_order"
  | "no_order"
  | "provider_unavailable"
  | "unknown_outcome"
  | "amount_mismatch"
  | "currency_mismatch"
  | "verification_failed"
  | "error";

export interface CheckoutStartOutcome {
  /** Short-lived hosted-checkout handle. Not a credential. */
  paymentSessionId: string | null;
  providerOrderId: string;
  /** Always "sandbox" in Phase 5. */
  mode: "sandbox";
  amount: number;
  currency: string;
  attempt: number;
  paymentStatus: PaymentStatus;
  /** True when an existing in-flight order was reused. */
  reused: boolean;
  /** True when the payment was already verified — nothing left to pay. */
  alreadyPaid: boolean;
}

export interface CheckoutSnapshot {
  paymentStatus: PaymentStatus | null;
  registrationStatus: RegistrationStatus | null;
  providerOrderId: string | null;
  amount: number | null;
  currency: string | null;
  attempt: number;
  failureReason: string | null;
}

export class CashfreeCheckoutUnavailable extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super("Online payment is not available for this registration.");
    this.name = "CashfreeCheckoutUnavailable";
    this.reason = reason;
  }
}

function log(event: string, fields: Record<string, unknown>): void {
  console.info(`[cashfree.checkout] ${event}`, JSON.stringify(redactPayload(fields)));
}

/**
 * Resolves the Cashfree driver through the gateway registry (never by
 * instantiating one ad hoc at the call site), registering it on first use. The
 * registry entry stays `available: false`; the sandbox gate below is what
 * decides reachability.
 */
export function resolveCashfreeDriver(): CashfreeGatewayDriver {
  const existing = getPaymentGatewayDriver("cashfree");
  if (existing) return existing as CashfreeGatewayDriver;
  const driver = createCashfreeGatewayDriver();
  registerPaymentGatewayDriver(driver);
  return driver;
}

/** Throws `CashfreeCheckoutUnavailable` unless this deployment opted in. */
export function assertCashfreeCheckoutEnabled(): void {
  const gate = resolveCashfreeCheckoutGate();
  if (!gate.enabled) throw new CashfreeCheckoutUnavailable(gate.reason);
}

interface IntentRow {
  action: "created" | "reused" | "retry" | "already_paid";
  payment_id: string;
  payment_status: PaymentStatus;
  registration_status: RegistrationStatus;
  provider_order_id: string | null;
  amount: string | number;
  currency: string;
  attempt: number;
}

/**
 * Materialises the payment row for a gateway attempt. The database function
 * locks the registration, re-derives the amount from tournament settings and
 * either reuses the in-flight attempt or opens a new one after a failure.
 */
export async function prepareCashfreePaymentIntent(
  supabase: SupabaseClient,
  registrationToken: string,
  couponCode?: string | null,
): Promise<IntentRow> {
  const { data, error } = await supabase.rpc("gateway_prepare_payment_intent_with_coupon", {
    _registration_token: registrationToken,
    _provider: "cashfree",
    _coupon_code: couponCode ?? null,
    _reuse_saved_coupon: couponCode === undefined,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new CashfreeError("invalid_order", "No payment intent was returned.");
  return data as unknown as IntentRow;
}

/**
 * Starts (or resumes) the participant checkout for one registration token.
 *
 * IDEMPOTENT: a second call while an attempt is in flight reuses the existing
 * Cashfree order (deterministic order id + the Phase 1 unique indexes), so a
 * double-tap cannot create two orders or charge twice.
 */
export async function startCashfreeCheckout(
  supabase: SupabaseClient,
  registrationToken: string,
  driver: CashfreeGatewayDriver = resolveCashfreeDriver(),
  couponCode?: string | null,
): Promise<CheckoutStartOutcome> {
  assertCashfreeCheckoutEnabled();

  const intent = await prepareCashfreePaymentIntent(supabase, registrationToken, couponCode);
  const amount = toAmount(intent.amount);

  if (intent.action === "already_paid" || intent.payment_status === "approved") {
    log("already_paid", { payment_id: intent.payment_id });
    return {
      paymentSessionId: null,
      providerOrderId: intent.provider_order_id ?? "",
      mode: "sandbox",
      amount,
      currency: intent.currency,
      attempt: intent.attempt,
      paymentStatus: "approved",
      reused: true,
      alreadyPaid: true,
    };
  }

  const order = await ensureCashfreeOrder(supabase, intent.payment_id, driver);

  // A reused order has no fresh session id (Cashfree issues one per creation),
  // so a resumed checkout needs a new session for the SAME order id.
  let paymentSessionId = order.paymentSessionId;
  if (!paymentSessionId && order.reused) {
    paymentSessionId = await recreateSessionForOrder(driver, order.providerOrderId);
  }

  log("started", {
    payment_id: intent.payment_id,
    provider_order_id: order.providerOrderId,
    attempt: order.attempt,
    reused: order.reused,
    action: intent.action,
    session_present: Boolean(paymentSessionId),
  });

  return {
    paymentSessionId,
    providerOrderId: order.providerOrderId,
    mode: "sandbox",
    amount: order.amount,
    currency: order.currency,
    attempt: order.attempt,
    paymentStatus: intent.payment_status,
    reused: order.reused,
    alreadyPaid: false,
  };
}

/**
 * Re-reads a Cashfree order to obtain a usable payment session id for a resumed
 * checkout. Cashfree returns the order's own `payment_session_id`, so no second
 * order is created. Returns null when the provider does not supply one.
 */
async function recreateSessionForOrder(
  driver: CashfreeGatewayDriver,
  providerOrderId: string,
): Promise<string | null> {
  try {
    return await driver.getPaymentSessionId(providerOrderId);
  } catch (error) {
    log("session_lookup_failed", {
      provider_order_id: providerOrderId,
      code: error instanceof CashfreeError ? error.code : "provider_error",
    });
    return null;
  }
}

interface SnapshotRow {
  registration_status: RegistrationStatus | null;
  payment_id: string | null;
  payment_status: PaymentStatus | null;
  provider_order_id: string | null;
  provider_status: string | null;
  amount: string | number | null;
  currency: string | null;
  attempt: number | null;
  paid_at: string | null;
  failure_reason: string | null;
}

async function loadSnapshot(
  supabase: SupabaseClient,
  registrationToken: string,
): Promise<SnapshotRow> {
  const { data, error } = await supabase.rpc("gateway_payment_snapshot", {
    _registration_token: registrationToken,
    _provider: "cashfree",
  });
  if (error) throw new Error(error.message);
  return (data ?? {}) as unknown as SnapshotRow;
}

function toSnapshot(row: SnapshotRow): CheckoutSnapshot {
  return {
    paymentStatus: row.payment_status ?? null,
    registrationStatus: row.registration_status ?? null,
    providerOrderId: row.provider_order_id ?? null,
    amount: row.amount == null ? null : toAmount(row.amount),
    currency: row.currency ?? null,
    attempt: row.attempt ?? 1,
    failureReason: row.failure_reason ?? null,
  };
}

export interface CheckoutSyncOutcome {
  result: CheckoutSyncResult;
  snapshot: CheckoutSnapshot;
}

/**
 * Server-side reconciliation, used when the payer returns from checkout and by
 * the polling UI.
 *
 * The browser's claim is irrelevant: the provider order id comes from our own
 * payment row, the outcome comes from Cashfree's API, and the state change is
 * applied by `public.gateway_apply_payment_webhook` — the same atomic function
 * the webhook uses, with the same amount/currency validation and the same
 * `(provider, provider_event_id)` idempotency claim. A missing or delayed
 * webhook therefore cannot leave a paid registration unconfirmed, and a
 * reconciliation cannot confirm anything Cashfree has not settled.
 */
export async function syncCashfreeCheckout(
  supabase: SupabaseClient,
  registrationToken: string,
  driver: CashfreeGatewayDriver = resolveCashfreeDriver(),
): Promise<CheckoutSyncOutcome> {
  assertCashfreeCheckoutEnabled();

  const row = await loadSnapshot(supabase, registrationToken);
  const snapshot = toSnapshot(row);

  if (snapshot.paymentStatus === "approved") {
    return { result: "already_paid", snapshot };
  }
  if (!snapshot.providerOrderId) {
    return { result: "no_order", snapshot };
  }

  let provider;
  try {
    provider = await driver.getPaymentStatus(snapshot.providerOrderId);
  } catch (error) {
    log("provider_unavailable", {
      provider_order_id: snapshot.providerOrderId,
      code: error instanceof CashfreeError ? error.code : "provider_error",
    });
    return { result: "provider_unavailable", snapshot };
  }

  // Nothing to apply until the provider reaches a state worth recording.
  if (provider.outcome === "created") {
    return { result: "pending", snapshot };
  }

  const eventId = `reconcile_${snapshot.providerOrderId}_${provider.providerPaymentId ?? provider.outcome}_${provider.providerStatus ?? "unknown"}`;

  const { data, error } = await supabase.rpc("gateway_apply_payment_webhook", {
    _provider: "cashfree",
    _provider_order_id: snapshot.providerOrderId,
    _provider_event_id: eventId,
    _event_type: "gateway_reconcile",
    _outcome: provider.outcome,
    _provider_payment_id: provider.providerPaymentId,
    _provider_status: provider.providerStatus,
    _amount: provider.amount,
    _currency: provider.currency,
    _paid_at: provider.paidAt,
    _failure_reason: provider.failureReason,
    _verified: true,
    _failure_code: null,
    _payload: redactPayload({
      source: "reconcile",
      provider_order_id: snapshot.providerOrderId,
      provider_status: provider.providerStatus,
      outcome: provider.outcome,
      environment: driver.environment,
    }) as Record<string, unknown>,
  });
  if (error) {
    log("apply_failed", { provider_order_id: snapshot.providerOrderId });
    console.error("[cashfree.checkout] reconcile apply failed", error.message);
    return { result: "error", snapshot };
  }

  const result =
    (((data ?? {}) as Record<string, unknown>)["result"] as CheckoutSyncResult) ?? "error";
  const after = toSnapshot(await loadSnapshot(supabase, registrationToken));
  log("reconciled", {
    provider_order_id: snapshot.providerOrderId,
    outcome: provider.outcome,
    result,
    payment_status: after.paymentStatus,
  });
  return { result, snapshot: after };
}

/**
 * Maps any orchestration failure to a safe, machine-readable reason plus a
 * participant-facing message. No provider detail, no credential, no PII.
 */
export function toCheckoutFailure(error: unknown): { reason: string; message: string } {
  if (error instanceof CashfreeCheckoutUnavailable) {
    return { reason: error.reason, message: error.message };
  }
  if (error instanceof CashfreeError) {
    return {
      reason: error.code,
      message: "The payment could not be started. Please try again in a moment.",
    };
  }
  const raw = error instanceof Error ? error.message : "";
  for (const code of [
    "PAYMENT_REGISTRATION_NOT_FOUND",
    "PAYMENT_REGISTRATION_CLOSED",
    "PAYMENT_NOT_REQUIRED",
    "PAYMENT_PROVIDER_MISMATCH",
    "PAYMENT_ATTEMPT_LIMIT",
  ]) {
    if (raw.includes(code)) return { reason: code, message: CHECKOUT_MESSAGES[code]! };
  }
  return {
    reason: "error",
    message: "Something went wrong starting the payment. Please try again.",
  };
}

const CHECKOUT_MESSAGES: Readonly<Record<string, string>> = {
  PAYMENT_REGISTRATION_NOT_FOUND: "This payment link is not available.",
  PAYMENT_REGISTRATION_CLOSED: "This registration has already been decided.",
  PAYMENT_NOT_REQUIRED: "No payment is required for this registration.",
  PAYMENT_PROVIDER_MISMATCH:
    "This registration is being paid through a different method. Please contact the organizer.",
  PAYMENT_ATTEMPT_LIMIT: "Too many payment attempts. Please contact the organizer.",
};

/** Read-only state for the participant screen. No provider call, no writes. */
export async function readCashfreeCheckoutSnapshot(
  supabase: SupabaseClient,
  registrationToken: string,
): Promise<CheckoutSnapshot> {
  return toSnapshot(await loadSnapshot(supabase, registrationToken));
}
