// Phase 9.2 — PayU hosted-checkout initiation (server-only).
//
// Reuses the existing provider-neutral pieces:
//   intent  -> public.gateway_prepare_payment_intent (locks, derives amount, reuses attempt)
//   amount  -> assertServerDerivedAmount             (payment row vs tournament settings)
//   persist -> registration_payments.provider_order_id / provider_idempotency_key
//   audit   -> registration_payment_events
//
// This phase only builds the PayU handoff. It never marks anything paid: the
// return URL is NOT proof of payment (Phase 9.3 verifies the PayU response).

import type { SupabaseClient } from "@supabase/supabase-js";

import type { PaymentStatus } from "@/lib/payment";
import {
  buildPayuCheckoutPayload,
  buildPayuTxnId,
  resolvePayuCheckoutGate,
  resolvePayuConfig,
  type PayuCheckoutPayload,
} from "@/lib/payment/payu";
import { resolveAppBaseUrl } from "@/lib/notifications/app-base-url.server";

import {
  assertServerDerivedAmount,
  loadGatewayPayment,
  loadRegistrationIdentity,
} from "./cashfreeGateway.server";
import type { RegistrationPaymentGatewayRow } from "./payment.types";
import type { PayuAttemptRef, PayuReconcileState } from "./payuReconcile.server";

export const PAYU_RETURN_PATH = "/api/public/payment/payu-return";
export const PAYU_EVENT_CHECKOUT_CREATED = "gateway_order_created";
export const PAYU_EVENT_CHECKOUT_REUSED = "gateway_order_reused";
export const PAYU_EVENT_CHECKOUT_FAILED = "gateway_order_failed";

export class PayuCheckoutError extends Error {
  readonly reason: string;
  constructor(reason: string, message = "Online payment is not available for this registration.") {
    super(message);
    this.name = "PayuCheckoutError";
    this.reason = reason;
  }
}

export interface PayuIntentRow {
  action: "created" | "reused" | "reused_locked" | "retry" | "already_paid";
  payment_id: string;
  payment_status: PaymentStatus;
  provider_order_id: string | null;
  amount: string | number;
  currency: string;
  attempt: number;
  /** Attempt-ledger id; absent before the ledger migration is applied. */
  attempt_id?: string | null;
  /** Set once ChessManager has handed this attempt to PayU. */
  checkout_started_at?: string | null;
  tournament_name?: string | null;
}

export type PayuCheckoutClaim = "claimed" | "already_started" | "unknown_attempt";

export interface PayuIdentity {
  full_name: string;
  email: string | null;
  phone: string | null;
  public_token: string;
}

export interface PayuCheckoutStartOutcome {
  mode: "test" | "live";
  txnid: string;
  amount: number;
  currency: string;
  attempt: number;
  paymentStatus: PaymentStatus;
  reused: boolean;
  alreadyPaid: boolean;
  /**
   * True when this attempt was already handed to PayU and PayU's status could
   * not settle it yet (approve in the UPI app, or check again shortly). No new
   * checkout form is issued for the same txnid.
   */
  inProgress: boolean;
  /** Result of the server-side PayU status check, when one ran. */
  reconcileState: PayuReconcileState | null;
  /** Null when already paid or in progress. */
  checkout: PayuCheckoutPayload | null;
}

/** Injectable boundary so the orchestration is testable without a database. */
export interface PayuCheckoutDeps {
  env: Record<string, string | undefined>;
  baseUrl: string | null;
  prepareIntent(token: string, couponCode?: string | null): Promise<PayuIntentRow>;
  loadPayment(paymentId: string): Promise<RegistrationPaymentGatewayRow | null>;
  loadIdentity(registrationId: string): Promise<PayuIdentity | null>;
  assertAmount(payment: RegistrationPaymentGatewayRow): Promise<number>;
  /** Claims the txnid on the row only while it has none. Returns false if lost. */
  claimTxn(paymentId: string, txnid: string): Promise<boolean>;
  recordEvent(
    payment: RegistrationPaymentGatewayRow,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<void>;
  /**
   * Atomic one-time claim of an attempt's gateway handoff
   * (gateway_claim_attempt_checkout). Production deps always provide it.
   */
  claimCheckout?(attemptId: string): Promise<PayuCheckoutClaim>;
  /** Server-side PayU status check for an attempt already handed off. */
  reconcile?(ref: PayuAttemptRef): Promise<PayuReconcileState>;
  /**
   * Latest PayU handoff time of any EARLIER attempt of this payment (ISO), or
   * null. Used only for the short retry cooldown; absent → no cooldown.
   */
  lastHandoffAt?(paymentId: string, currentAttempt: number): Promise<string | null>;
}

/**
 * Minimum gap between two PayU handoffs for the same registration. Prevents a
 * burst of fresh attempts (each one a separate PayU transaction that risk
 * engines count) after a decline. Status checks and resuming the SAME attempt
 * are never delayed by it.
 */
export const PAYU_RETRY_COOLDOWN_MS = 60_000;

/** Seconds still to wait, or 0. Pure; exported for tests. */
export function payuRetryWaitSeconds(lastHandoffAt: string | null, now: number): number {
  if (!lastHandoffAt) return 0;
  const at = Date.parse(lastHandoffAt);
  if (!Number.isFinite(at)) return 0;
  const left = at + PAYU_RETRY_COOLDOWN_MS - now;
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

export function buildPayuReturnUrl(publicToken: string, baseUrl: string | null): string {
  if (!baseUrl) throw new PayuCheckoutError("invalid_return_url");
  const url = `${baseUrl.replace(/\/+$/, "")}${PAYU_RETURN_PATH}?t=${encodeURIComponent(publicToken)}`;
  return url;
}

/**
 * The payer email sent to PayU: the registrant's own validated email, or null.
 * No placeholder address is ever generated; a registration without a real
 * email must add one (participant details) before checkout can start.
 */
export function resolvePayuPayerEmail(email: string | null): string | null {
  const given = (email ?? "").trim();
  return /^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/.test(given) ? given : null;
}

/** Safe structured failure log: no email, hash, key, salt or payload. */
function logCheckoutFailure(paymentId: string, txnid: string, reason: string): void {
  console.error(
    "[payu.checkout] failed",
    JSON.stringify({ provider: "payu", paymentId, txnid, reason, at: new Date().toISOString() }),
  );
}

/** Live PayU never posts back to localhost or a non-HTTPS origin. */
export function assertLiveSafeReturnUrl(mode: "test" | "live", url: string): string {
  if (mode !== "live") return url;
  const { protocol, hostname } = new URL(url);
  if (protocol !== "https:" || /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(hostname)) {
    throw new PayuCheckoutError("invalid_return_url");
  }
  return url;
}

export function createPayuCheckoutDeps(supabase: SupabaseClient): PayuCheckoutDeps {
  return {
    env: process.env as Record<string, string | undefined>,
    baseUrl: resolveAppBaseUrl(),
    async prepareIntent(token, couponCode) {
      const { data, error } = await supabase.rpc("gateway_prepare_payment_intent_with_coupon", {
        _registration_token: token,
        _provider: "payu",
        _coupon_code: couponCode ?? null,
        _reuse_saved_coupon: couponCode === undefined,
      });
      if (error) throw new Error(error.message);
      if (!data) throw new PayuCheckoutError("invalid_order");
      return data as unknown as PayuIntentRow;
    },
    loadPayment: (id) => loadGatewayPayment(supabase, id),
    async lastHandoffAt(paymentId, currentAttempt) {
      const { data, error } = await supabase
        .from("registration_payment_attempts")
        .select("checkout_started_at")
        .eq("payment_id", paymentId)
        .lt("attempt", currentAttempt)
        .not("checkout_started_at", "is", null)
        .order("checkout_started_at", { ascending: false })
        .limit(1);
      // Ledger missing or unreadable → no cooldown (previous behaviour).
      if (error || !data?.length) return null;
      return (data[0] as { checkout_started_at: string | null }).checkout_started_at;
    },
    loadIdentity: (id) => loadRegistrationIdentity(supabase, id),
    assertAmount: (payment) => assertServerDerivedAmount(supabase, payment),
    async claimTxn(paymentId, txnid) {
      const { data, error } = await supabase
        .from("registration_payments")
        .update({
          provider_order_id: txnid,
          provider_idempotency_key: `${txnid}_init`,
          provider_status: "initiated",
        })
        .eq("id", paymentId)
        .is("provider_order_id", null)
        .select("id");
      if (error) return false;
      return Array.isArray(data) && data.length === 1;
    },
    async recordEvent(payment, eventType, payload) {
      const { error } = await supabase.from("registration_payment_events").insert({
        payment_id: payment.id,
        registration_id: payment.registration_id,
        organization_id: payment.organization_id,
        event_type: eventType,
        provider: "payu",
        processing_status: "processed",
        processed_at: new Date().toISOString(),
        payload,
      });
      if (error) console.error("[payu.checkout] event write failed");
    },
    async claimCheckout(attemptId) {
      const { data, error } = await supabase.rpc("gateway_claim_attempt_checkout", {
        _attempt_id: attemptId,
      });
      if (error) throw new Error(error.message);
      const result = (data as { result?: string } | null)?.result;
      return result === "claimed" || result === "already_started" ? result : "unknown_attempt";
    },
    async reconcile(ref) {
      const [{ reconcilePayuAttempt }, { createPayuReconcileDeps }] = await Promise.all([
        import("./payuReconcile.server"),
        import("./payuReconcileDeps.server"),
      ]);
      return reconcilePayuAttempt(ref, createPayuReconcileDeps(supabase));
    },
  };
}

/**
 * Starts (or resumes) the PayU hosted checkout for one registration token.
 * The browser supplies only the token; everything else is server-derived.
 */
export async function startPayuCheckout(
  registrationToken: string,
  deps: PayuCheckoutDeps,
  /** Internal: one automatic re-prepare after a reconciled failed attempt. */
  depth = 0,
  couponCode?: string | null,
): Promise<PayuCheckoutStartOutcome> {
  const gate = resolvePayuCheckoutGate(deps.env);
  if (!gate.enabled) throw new PayuCheckoutError(gate.reason);
  const { config } = resolvePayuConfig(deps.env);
  // The config mode must match the gate: no live→test fallback, ever.
  if (!config || config.mode !== gate.mode) throw new PayuCheckoutError("missing_credentials");

  const intent =
    couponCode === undefined
      ? await deps.prepareIntent(registrationToken)
      : await deps.prepareIntent(registrationToken, couponCode);
  if (intent.action === "already_paid" || intent.payment_status === "approved") {
    return {
      mode: config.mode,
      txnid: intent.provider_order_id ?? "",
      amount: Number(intent.amount),
      currency: intent.currency,
      attempt: intent.attempt,
      paymentStatus: "approved",
      reused: true,
      alreadyPaid: true,
      inProgress: false,
      reconcileState: null,
      checkout: null,
    };
  }

  const payment = await deps.loadPayment(intent.payment_id);
  if (!payment || payment.provider !== "payu") throw new PayuCheckoutError("invalid_order");
  if (payment.status === "approved" || payment.status === "rejected") {
    throw new PayuCheckoutError("invalid_state");
  }

  const currency = (payment.currency ?? "INR").toUpperCase();
  const attempt = payment.attempt_count ?? 1;
  const txnid = buildPayuTxnId(payment.id, attempt);
  const ledgerEnabled = Boolean(intent.attempt_id && deps.claimCheckout);

  // This attempt was already handed to PayU: never issue its form again.
  // Ask PayU (server-side) what happened instead.
  const alreadyStarted = async (): Promise<PayuCheckoutStartOutcome> => {
    const state: PayuReconcileState = deps.reconcile
      ? await deps.reconcile({
          paymentId: payment.id,
          attemptId: intent.attempt_id ?? null,
          txnid,
          amount: payment.amount,
        })
      : "unavailable";
    if ((state === "failed" || state === "abandoned") && depth === 0) {
      // Closed by verified evidence: the next prepare creates a NEW attempt.
      return startPayuCheckout(registrationToken, deps, depth + 1, couponCode);
    }
    return {
      mode: config.mode,
      txnid,
      amount: Number(payment.amount),
      currency,
      attempt,
      paymentStatus: state === "paid" ? "approved" : payment.status,
      reused: true,
      alreadyPaid: state === "paid",
      inProgress: state !== "paid",
      reconcileState: state,
      checkout: null,
    };
  };

  if (ledgerEnabled && intent.checkout_started_at) return alreadyStarted();

  // A NEW attempt right after an earlier handoff: wait out the cooldown.
  // Nothing is sent to PayU and nothing is resubmitted automatically.
  if (deps.lastHandoffAt && attempt > 1) {
    const wait = payuRetryWaitSeconds(await deps.lastHandoffAt(payment.id, attempt), Date.now());
    if (wait > 0) {
      logCheckoutFailure(payment.id, txnid, "retry_cooldown");
      throw new PayuCheckoutError("retry_cooldown");
    }
  }

  let amount: number;
  try {
    amount = await deps.assertAmount(payment);
  } catch {
    throw new PayuCheckoutError("invalid_amount");
  }

  const identity = await deps.loadIdentity(payment.registration_id);
  if (!identity) throw new PayuCheckoutError("invalid_customer");
  // Checked before any txnid claim or PayU handoff: nothing is sent without a real email.
  const payerEmail = resolvePayuPayerEmail(identity.email);
  if (!payerEmail) throw new PayuCheckoutError("missing_email");

  let reused: boolean;
  if (payment.provider_order_id) {
    if (payment.provider_order_id !== txnid) throw new PayuCheckoutError("invalid_state");
    reused = true;
  } else {
    const claimed = await deps.claimTxn(payment.id, txnid);
    if (!claimed) {
      // A concurrent click claimed first; accept only if it stored the same id.
      const fresh = await deps.loadPayment(payment.id);
      if (fresh?.provider_order_id !== txnid) throw new PayuCheckoutError("duplicate_order");
    }
    reused = !claimed;
  }

  let checkout: PayuCheckoutPayload;
  try {
    checkout = buildPayuCheckoutPayload(config, {
      txnid,
      amount,
      currency,
      productinfo: intent.tournament_name ?? "Tournament entry fee",
      firstname: identity.full_name,
      email: payerEmail,
      phone: identity.phone,
      returnUrl: assertLiveSafeReturnUrl(
        config.mode,
        buildPayuReturnUrl(identity.public_token, deps.baseUrl),
      ),
    });
  } catch (error) {
    const reason = error instanceof PayuCheckoutError ? error.reason : "payload_error";
    logCheckoutFailure(payment.id, txnid, reason);
    await deps.recordEvent(payment, PAYU_EVENT_CHECKOUT_FAILED, { txnid, reason });
    throw error instanceof PayuCheckoutError ? error : new PayuCheckoutError("payload_error");
  }

  // Claimed last, after the form is fully built, so a build failure never
  // leaves an attempt marked as handed off. One gateway handoff per attempt, decided atomically in the database.
  // Concurrent clicks / other tabs lose the claim and get a status check.
  if (ledgerEnabled) {
    const claim = await deps.claimCheckout!(intent.attempt_id!);
    if (claim === "already_started") return alreadyStarted();
    if (claim !== "claimed") throw new PayuCheckoutError("invalid_state");
  }

  // Audit: never the hash, key or salt.
  await deps.recordEvent(
    payment,
    reused ? PAYU_EVENT_CHECKOUT_REUSED : PAYU_EVENT_CHECKOUT_CREATED,
    {
      txnid,
      amount,
      currency,
      attempt,
      mode: config.mode,
    },
  );

  return {
    mode: config.mode,
    txnid,
    amount,
    currency,
    attempt,
    paymentStatus: payment.status,
    reused,
    alreadyPaid: false,
    inProgress: false,
    reconcileState: null,
    checkout,
  };
}

const MESSAGES: Readonly<Record<string, string>> = {
  PAYMENT_REGISTRATION_NOT_FOUND: "This payment link is not available.",
  PAYMENT_REGISTRATION_CLOSED: "This registration has already been decided.",
  PAYMENT_NOT_REQUIRED: "No payment is required for this registration.",
  PAYMENT_PROVIDER_MISMATCH:
    "This registration is being paid through a different method. Please contact the organizer.",
  PAYMENT_ATTEMPT_LIMIT: "Too many payment attempts. Please contact the organizer.",
};

/** Maps any failure to a safe, user-facing message. Never leaks internals. */
export function toPayuCheckoutFailure(error: unknown): { reason: string; message: string } {
  if (error instanceof PayuCheckoutError) {
    const unavailable = ["not_opted_in", "missing_credentials", "live_not_allowed"];
    return {
      reason: error.reason,
      message: unavailable.includes(error.reason)
        ? "Online payment is not available right now. Please contact the organizer."
        : error.reason === "invalid_customer"
          ? "Your registration needs a valid name and email before paying online. Please contact the organizer."
          : error.reason === "missing_email"
            ? "Please add your email address in your participant details (View details → edit), then try paying again."
            : error.reason === "retry_cooldown"
              ? "Your last payment attempt was just declined. Please wait a minute before trying again, or try a different payment method."
              : "The payment could not be started. Please try again in a moment.",
    };
  }
  const raw = error instanceof Error ? error.message : "";
  for (const code of Object.keys(MESSAGES)) {
    if (raw.includes(code)) return { reason: code, message: MESSAGES[code]! };
  }
  return {
    reason: "error",
    message: "Something went wrong starting the payment. Please try again.",
  };
}
