// Cashfree Phase 3 — inbound webhook orchestration.
//
// Server-only by filename. The ONLY component that turns a provider callback
// into a payment fact, and it never trusts the callback:
//
//   1. signature  verified against the RAW body before any parsing;
//   2. truth      the payment state is re-read from the Cashfree API
//                 (`getPaymentStatus`); the webhook body is treated as a
//                 notification, never as evidence;
//   3. money      amount + currency are compared against the Chess Manager
//                 payment row, inside the database, in the same transaction;
//   4. atomicity  the event claim, the payment transition and the registration
//                 confirmation happen in ONE call to
//                 `public.gateway_apply_payment_webhook`;
//   5. idempotency the `(provider, provider_event_id)` unique index makes a
//                 redelivery a no-op with a `duplicate` result.
//
// Cashfree remains `available: false` in the provider registry: this path only
// ever fires for a payment that already carries a Cashfree provider order id,
// which no participant can create in this phase.

import type { SupabaseClient } from "@supabase/supabase-js";

import type { GatewayPaymentSnapshot } from "@/lib/payment";
import {
  CashfreeError,
  createCashfreeGatewayDriver,
  redactPayload,
  type CashfreeGatewayDriver,
} from "@/lib/payment/cashfree";
import {
  resolveCashfreeWebhookSecret,
  type CashfreeWebhookPayload,
} from "@/lib/payment/cashfree/webhook";
import { publishRegistrationConfirmed } from "@/lib/notifications";
import { resolveRegistrationNotificationContext } from "@/services/registration/notificationContext.server";

/** Event type written to `registration_payment_events` for a webhook delivery. */
export const CASHFREE_EVENT_WEBHOOK = "gateway_webhook";

/** Provider-facing outcome of one webhook delivery. */
export type CashfreeWebhookResult =
  | "paid"
  | "pending"
  | "failed"
  | "duplicate"
  | "already_paid"
  | "stale_ignored"
  | "unknown_order"
  | "unknown_outcome"
  | "amount_mismatch"
  | "currency_mismatch"
  | "verification_failed"
  | "unverified"
  | "not_configured"
  | "provider_unavailable"
  | "error";

export interface CashfreeWebhookResponse {
  /** HTTP status the route returns to Cashfree. */
  status: number;
  body: { result: CashfreeWebhookResult; reason?: string };
}

export interface ProcessCashfreeWebhookInput {
  rawBody: string;
  headers: Readonly<Record<string, string>>;
  supabase: SupabaseClient;
  driver?: CashfreeGatewayDriver;
  /** Injected clock, for deterministic tests. */
  nowMs?: number;
}

/**
 * Cashfree retries a delivery that does not return 2xx. A retry is only useful
 * when the failure is transient, so a transient failure answers 503 and every
 * permanent refusal answers 4xx: a bad signature or a mismatching amount is
 * never retried into success.
 */
const RETRYABLE_PROVIDER_CODES = new Set(["timeout", "network_error"]);

/** Transient = worth a redelivery: a timeout, a network fault or a 5xx. */
function isRetryable(error: unknown): boolean {
  if (!(error instanceof CashfreeError)) return true;
  if (RETRYABLE_PROVIDER_CODES.has(error.code)) return true;
  return error.status !== null && error.status >= 500;
}

function log(event: string, fields: Record<string, unknown>): void {
  // Structured, non-PII, credential-free. Order/event ids only.
  console.info(`[cashfree.webhook] ${event}`, JSON.stringify(redactPayload(fields)));
}

interface ApplyArgs {
  orderId: string;
  eventId: string;
  eventType: string;
  outcome: string;
  snapshot: GatewayPaymentSnapshot | null;
  verified: boolean;
  failureCode: string | null;
  payload: Record<string, unknown>;
}

async function applyWebhook(
  supabase: SupabaseClient,
  args: ApplyArgs,
): Promise<{ result: CashfreeWebhookResult; raw: Record<string, unknown> }> {
  const { data, error } = await supabase.rpc("gateway_apply_payment_webhook", {
    _provider: "cashfree",
    _provider_order_id: args.orderId,
    _provider_event_id: args.eventId,
    _event_type: args.eventType,
    _outcome: args.outcome,
    _provider_payment_id: args.snapshot?.providerPaymentId ?? null,
    _provider_status: args.snapshot?.providerStatus ?? null,
    _amount: args.snapshot?.amount ?? null,
    _currency: args.snapshot?.currency ?? null,
    _paid_at: args.snapshot?.paidAt ?? null,
    _failure_reason: args.snapshot?.failureReason ?? null,
    _verified: args.verified,
    _failure_code: args.failureCode,
    _payload: redactPayload(args.payload) as Record<string, unknown>,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Record<string, unknown>;
  return { result: (raw["result"] as CashfreeWebhookResult) ?? "error", raw };
}

/**
 * Tells the player their registration is confirmed after a successful gateway
 * payment. Only fires when the database says THIS delivery confirmed the
 * registration (`registration_confirmed`), so a redelivery — which returns
 * `duplicate`/`already_paid` — sends nothing. The publisher is additionally
 * keyed by registration, so even a concurrent confirmation cannot double-send.
 * Notification failures never change the webhook response: the money is
 * already recorded, and Cashfree must not retry over a messaging error.
 */
export async function publishGatewayConfirmation(
  supabase: SupabaseClient,
  raw: Record<string, unknown>,
): Promise<void> {
  if (raw["registration_confirmed"] !== true) return;
  const registrationId = raw["registration_id"];
  if (typeof registrationId !== "string" || registrationId === "") return;
  try {
    const context = await resolveRegistrationNotificationContext(supabase, registrationId);
    if (!context) return;
    const registrationNumber =
      typeof raw["registration_number"] === "string"
        ? (raw["registration_number"] as string)
        : context.registrationNumber;
    await publishRegistrationConfirmed({
      organizationId: context.organizationId,
      organizationName: context.organizationName,
      tournamentId: context.tournamentId,
      tournamentName: context.tournamentName,
      registrationId,
      registrationNumber,
      fullName: context.fullName,
      email: context.email,
      phone: context.phone,
      trackingUrl: context.trackingUrl,
      confirmedAt: new Date().toISOString(),
      eventDate: context.eventDate,
      eventTime: context.eventTime,
      venue: context.venue,
      socialPreviewImageUrl: context.socialPreviewImageUrl,
      confirmedBy: "system",
    });
  } catch (cause) {
    console.error("[cashfree.webhook] confirmation notification failed", cause);
  }
}

/** HTTP status for each database outcome. 2xx means "do not retry, handled". */
function statusFor(result: CashfreeWebhookResult): number {
  switch (result) {
    case "paid":
    case "pending":
    case "failed":
    case "duplicate":
    case "already_paid":
    case "stale_ignored":
      return 200;
    case "unknown_order":
      return 404;
    case "provider_unavailable":
    case "not_configured":
      return 503;
    default:
      return 422;
  }
}

function auditPayload(
  payload: CashfreeWebhookPayload,
  snapshot: GatewayPaymentSnapshot | null,
): Record<string, unknown> {
  return {
    event_type: payload.type,
    event_time: payload.eventTime,
    order_id: payload.orderId,
    payload_payment_status: payload.paymentStatus,
    payload_amount: payload.paymentAmount ?? payload.orderAmount,
    payload_currency: payload.paymentCurrency ?? payload.orderCurrency,
    // What the Cashfree API itself says. This, not the body, is what is applied.
    verified_status: snapshot?.providerStatus ?? null,
    verified_outcome: snapshot?.outcome ?? null,
    verified_amount: snapshot?.amount ?? null,
    verified_currency: snapshot?.currency ?? null,
    payload_matches_provider: snapshot ? payload.outcome === snapshot.outcome : null,
  };
}

/**
 * Processes one inbound Cashfree webhook delivery end to end.
 *
 * Never throws to the route: every failure is converted into a status the
 * provider can act on.
 */
export async function processCashfreeWebhook(
  input: ProcessCashfreeWebhookInput,
): Promise<CashfreeWebhookResponse> {
  const driver = input.driver ?? createCashfreeGatewayDriver();

  // 1. Configuration. Without a secret nothing can be verified, so nothing is
  //    processed — a 503 asks Cashfree to redeliver once we are configured.
  if (!resolveCashfreeWebhookSecret()) {
    log("not_configured", { reason: "missing_webhook_secret" });
    return { status: 503, body: { result: "not_configured", reason: "missing_webhook_secret" } };
  }

  // 2. Signature over the raw body, before any parsing.
  const verification = driver.verifyWebhookDetailed({
    rawBody: input.rawBody,
    headers: input.headers,
    ...(input.nowMs === undefined ? {} : { nowMs: input.nowMs }),
  });
  if (!verification.valid || !verification.payload || !verification.event) {
    log("rejected", { failure: verification.failure });
    // 401: the caller is not provably Cashfree. Nothing is written, on purpose:
    // an unauthenticated caller must not be able to grow our audit table.
    return {
      status: 401,
      body: { result: "unverified", reason: verification.failure ?? "invalid" },
    };
  }

  const payload = verification.payload;
  const eventId = verification.event.providerEventId;

  // 3. Server-side truth. The body says what happened; Cashfree's API decides.
  let snapshot: GatewayPaymentSnapshot;
  try {
    snapshot = await driver.getPaymentStatus(payload.orderId);
  } catch (error) {
    const code = error instanceof CashfreeError ? error.code : "provider_error";
    if (isRetryable(error)) {
      log("provider_unavailable", { order_id: payload.orderId, event_id: eventId, code });
      return { status: 503, body: { result: "provider_unavailable", reason: code } };
    }
    // Permanent: record the refusal against the payment, then stop.
    try {
      const { result } = await applyWebhook(input.supabase, {
        orderId: payload.orderId,
        eventId,
        eventType: payload.type,
        outcome: "pending",
        snapshot: null,
        verified: false,
        failureCode: `status_lookup_${code}`,
        payload: auditPayload(payload, null),
      });
      log("verification_failed", { order_id: payload.orderId, event_id: eventId, code, result });
      return { status: statusFor(result), body: { result, reason: code } };
    } catch (writeError) {
      log("apply_failed", { order_id: payload.orderId, event_id: eventId, code });
      console.error("[cashfree.webhook] apply failed", (writeError as Error).message);
      return { status: 503, body: { result: "error" } };
    }
  }

  // 4. Apply atomically. Amount, currency, ordering and confirmation are all
  //    decided inside the database function.
  try {
    const { result, raw } = await applyWebhook(input.supabase, {
      orderId: payload.orderId,
      eventId,
      eventType: payload.type,
      outcome: snapshot.outcome,
      snapshot,
      verified: true,
      failureCode: null,
      payload: auditPayload(payload, snapshot),
    });
    log("applied", {
      order_id: payload.orderId,
      event_id: eventId,
      provider_status: snapshot.providerStatus,
      result,
    });
    if (result === "paid") await publishGatewayConfirmation(input.supabase, raw);
    return { status: statusFor(result), body: { result } };
  } catch (error) {
    // A write failure IS transient from the provider's point of view: ask for a
    // redelivery rather than silently losing a settled payment.
    console.error("[cashfree.webhook] apply failed", (error as Error).message);
    log("apply_failed", { order_id: payload.orderId, event_id: eventId });
    return { status: 503, body: { result: "error" } };
  }
}
