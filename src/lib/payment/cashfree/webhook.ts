// Cashfree Phase 3 — webhook signature verification and payload parsing.
//
// Pure and server-safe: node:crypto only, no Supabase, no HTTP, no React.
//
// CURRENT OFFICIAL CONTRACT (Cashfree PG webhook verification):
//   headers   x-webhook-signature   base64 HMAC-SHA256
//             x-webhook-timestamp   epoch seconds, part of the signed string
//             x-webhook-version     payload version, informational
//   signed    timestamp + rawBody   (string concatenation, in that order)
//   key       the webhook secret configured for the merchant
//   compare   constant time, against the RAW request body
//
// The raw body is NEVER re-serialised: `JSON.parse` happens only after the
// signature has been verified, so whitespace, ordering and encoding cannot
// drift between what Cashfree signed and what we verify.

import { createHmac, timingSafeEqual } from "node:crypto";

import type { GatewayOutcome, GatewayWebhookEvent, GatewayWebhookVerification } from "../gateway";
import type { CashfreeEnv } from "./config";
import { normalizeCashfreeStatus } from "./status";

export const CASHFREE_WEBHOOK_SIGNATURE_HEADER = "x-webhook-signature";
export const CASHFREE_WEBHOOK_TIMESTAMP_HEADER = "x-webhook-timestamp";
export const CASHFREE_WEBHOOK_VERSION_HEADER = "x-webhook-version";

/** Server-only variable holding the Cashfree webhook secret. */
export const CASHFREE_WEBHOOK_SECRET_ENV = "CASHFREE_WEBHOOK_SECRET";

/** Path of the Chess Manager webhook route; the provider notify URL target. */
export const CASHFREE_WEBHOOK_PATH = "/api/public/payment/cashfree-webhook";

/**
 * Replay window. A delivery whose signed timestamp is older than this is
 * refused even when the signature matches, so a captured request cannot be
 * replayed indefinitely. Cashfree retries well inside this window.
 */
export const CASHFREE_WEBHOOK_MAX_AGE_SECONDS = 15 * 60;

/** Largest webhook body we will read into memory before verifying. */
export const CASHFREE_WEBHOOK_MAX_BODY_BYTES = 64 * 1024;

export type CashfreeWebhookFailure =
  | "missing_secret"
  | "missing_signature"
  | "missing_timestamp"
  | "invalid_timestamp"
  | "stale_timestamp"
  | "invalid_signature"
  | "body_too_large"
  | "malformed_payload";

function readEnv(env: CashfreeEnv, name: string): string {
  return (env[name] ?? "").trim();
}

function processEnv(): CashfreeEnv {
  if (typeof process !== "undefined" && process.env) return process.env as CashfreeEnv;
  return {};
}

/**
 * The webhook secret, or `null` when it is not configured. Never logged, never
 * returned to a caller, never exposed through a `VITE_*` variable.
 */
export function resolveCashfreeWebhookSecret(env: CashfreeEnv = processEnv()): string | null {
  return readEnv(env, CASHFREE_WEBHOOK_SECRET_ENV) || null;
}

/** Case-insensitive header lookup over an already-collected header bag. */
export function readHeader(headers: Readonly<Record<string, string>>, name: string): string | null {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return null;
}

/** The exact string Cashfree signs: timestamp followed by the raw body. */
export function cashfreeSignedPayload(timestamp: string, rawBody: string): string {
  return `${timestamp}${rawBody}`;
}

/** Base64 HMAC-SHA256, the current documented Cashfree signature algorithm. */
export function computeCashfreeSignature(
  timestamp: string,
  rawBody: string,
  secret: string,
): string {
  return createHmac("sha256", secret)
    .update(cashfreeSignedPayload(timestamp, rawBody))
    .digest("base64");
}

function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export interface CashfreeSignatureCheck {
  valid: boolean;
  reason: CashfreeWebhookFailure | null;
}

/**
 * Verifies the signature against the RAW body. Callers must not parse the body
 * before calling this.
 */
export function verifyCashfreeWebhookSignature(input: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  secret: string | null;
  nowMs?: number;
  maxAgeSeconds?: number;
}): CashfreeSignatureCheck {
  if (!input.secret) return { valid: false, reason: "missing_secret" };
  if (!input.signature) return { valid: false, reason: "missing_signature" };
  if (!input.timestamp) return { valid: false, reason: "missing_timestamp" };

  const epochSeconds = Number(input.timestamp);
  if (!Number.isFinite(epochSeconds) || epochSeconds <= 0) {
    return { valid: false, reason: "invalid_timestamp" };
  }

  const maxAge = input.maxAgeSeconds ?? CASHFREE_WEBHOOK_MAX_AGE_SECONDS;
  if (maxAge > 0) {
    const nowSeconds = Math.floor((input.nowMs ?? Date.now()) / 1000);
    const ageSeconds = nowSeconds - epochSeconds;
    // Future-dated beyond a small clock skew is as suspicious as a stale replay.
    if (ageSeconds > maxAge || ageSeconds < -maxAge) {
      return { valid: false, reason: "stale_timestamp" };
    }
  }

  const expected = computeCashfreeSignature(input.timestamp, input.rawBody, input.secret);
  return constantTimeEquals(expected, input.signature)
    ? { valid: true, reason: null }
    : { valid: false, reason: "invalid_signature" };
}

// ---------------------------------------------------------------------------
// Payload
// ---------------------------------------------------------------------------

/** The subset of the documented Cashfree webhook payload this phase consumes. */
export interface CashfreeWebhookPayload {
  type: string;
  eventTime: string | null;
  orderId: string;
  orderAmount: number | null;
  orderCurrency: string | null;
  paymentId: string | null;
  paymentStatus: string | null;
  paymentAmount: number | null;
  paymentCurrency: string | null;
  paymentTime: string | null;
  failureReason: string | null;
  /** Normalised outcome from the payload; the provider API remains the source of truth. */
  outcome: GatewayOutcome | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }
  return null;
}

/**
 * Parses an already-verified raw body. Returns `null` for anything that is not
 * a recognisable Cashfree payment webhook — an unrecognised structure is never
 * guessed at.
 */
export function parseCashfreeWebhookPayload(rawBody: string): CashfreeWebhookPayload | null {
  let json: unknown;
  try {
    json = JSON.parse(rawBody) as unknown;
  } catch {
    return null;
  }

  const root = asRecord(json);
  if (!root) return null;

  const type = asString(root["type"]);
  const data = asRecord(root["data"]);
  if (!type || !data) return null;

  const order = asRecord(data["order"]);
  const payment = asRecord(data["payment"]);
  const errorDetails = asRecord(data["error_details"]) ?? asRecord(payment?.["error_details"]);

  const orderId = order ? asString(order["order_id"]) : null;
  if (!orderId) return null;

  const paymentStatus = payment ? asString(payment["payment_status"]) : null;

  return {
    type,
    eventTime: asString(root["event_time"]),
    orderId,
    orderAmount: order ? asNumber(order["order_amount"]) : null,
    orderCurrency: order ? asString(order["order_currency"]) : null,
    paymentId: payment ? asString(payment["cf_payment_id"]) : null,
    paymentStatus,
    paymentAmount: payment ? asNumber(payment["payment_amount"]) : null,
    paymentCurrency: payment ? asString(payment["payment_currency"]) : null,
    paymentTime: payment
      ? (asString(payment["payment_completion_time"]) ?? asString(payment["payment_time"]))
      : null,
    failureReason: errorDetails ? asString(errorDetails["error_description"]) : null,
    outcome: paymentStatus ? normalizeCashfreeStatus(paymentStatus) : null,
  };
}

/**
 * IDEMPOTENCY STRATEGY.
 *
 * The current Cashfree webhook payload carries no provider-issued event id, so
 * a deterministic key is derived from the strongest identifiers the payload
 * does provide:
 *
 *     {event type}:{order id}:{cf_payment_id | "no_payment"}:{payment status}
 *
 * Properties:
 *   * stable across redeliveries of the same event (Cashfree resends the same
 *     body), so a retry maps onto the same `provider_event_id`;
 *   * distinct for a genuine later event on the same order (a PENDING followed
 *     by a SUCCESS, or a second payment attempt with a new cf_payment_id);
 *   * derived only from provider-issued identifiers — never from a timestamp
 *     alone, which would make every redelivery look like a new event.
 */
export function buildCashfreeEventId(payload: CashfreeWebhookPayload): string {
  const parts = [
    payload.type,
    payload.orderId,
    payload.paymentId ?? "no_payment",
    (payload.paymentStatus ?? "unknown").toUpperCase(),
  ];
  return parts.join(":").slice(0, 128);
}

export interface CashfreeWebhookVerificationResult extends GatewayWebhookVerification {
  /** Present only when the signature verified and the payload parsed. */
  payload: CashfreeWebhookPayload | null;
  failure: CashfreeWebhookFailure | null;
}

/**
 * Full inbound-webhook check: signature against the raw body FIRST, JSON only
 * afterwards.
 */
export function verifyCashfreeWebhook(input: {
  rawBody: string;
  headers: Readonly<Record<string, string>>;
  secret?: string | null;
  env?: CashfreeEnv;
  nowMs?: number;
  maxAgeSeconds?: number;
}): CashfreeWebhookVerificationResult {
  const secret = input.secret ?? resolveCashfreeWebhookSecret(input.env ?? processEnv());

  if (Buffer.byteLength(input.rawBody, "utf8") > CASHFREE_WEBHOOK_MAX_BODY_BYTES) {
    return refuse("body_too_large", "The webhook body is larger than the accepted limit.");
  }

  const signatureInput: Parameters<typeof verifyCashfreeWebhookSignature>[0] = {
    rawBody: input.rawBody,
    signature: readHeader(input.headers, CASHFREE_WEBHOOK_SIGNATURE_HEADER),
    timestamp: readHeader(input.headers, CASHFREE_WEBHOOK_TIMESTAMP_HEADER),
    secret,
    ...(input.nowMs === undefined ? {} : { nowMs: input.nowMs }),
    ...(input.maxAgeSeconds === undefined ? {} : { maxAgeSeconds: input.maxAgeSeconds }),
  };
  const signature = verifyCashfreeWebhookSignature(signatureInput);
  if (!signature.valid) {
    return refuse(
      signature.reason ?? "invalid_signature",
      "The Cashfree webhook signature could not be verified.",
    );
  }

  const payload = parseCashfreeWebhookPayload(input.rawBody);
  if (!payload) {
    return refuse("malformed_payload", "The Cashfree webhook payload is not a payment event.");
  }

  const event: GatewayWebhookEvent = {
    provider: "cashfree",
    providerEventId: buildCashfreeEventId(payload),
    eventType: payload.type,
    providerOrderId: payload.orderId,
    providerPaymentId: payload.paymentId,
    outcome: payload.outcome,
    receivedAt: new Date(input.nowMs ?? Date.now()).toISOString(),
  };

  return { valid: true, event, payload, reason: null, failure: null };
}

function refuse(
  failure: CashfreeWebhookFailure,
  reason: string,
): CashfreeWebhookVerificationResult {
  return { valid: false, event: null, payload: null, reason, failure };
}
