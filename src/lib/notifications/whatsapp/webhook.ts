// Phase 5.8 — WhatsApp Cloud API delivery-status webhook (observability only).
//
// Pure and server-safe: node:crypto only. No Supabase, no HTTP, no React.
// Nothing here changes the sending pipeline, templates, normalization or the
// application DeliveryStatus enum.
//
// META CONTRACT
//   GET  ?hub.mode=subscribe&hub.verify_token=<token>&hub.challenge=<nonce>
//        -> 200 with the raw challenge body when mode and token match.
//   POST X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of the RAW body,
//        keyed with the Meta APP SECRET>.
//
// The raw body is never re-serialised: JSON.parse happens only after the
// signature check passes.

import { createHmac, timingSafeEqual } from "node:crypto";

export const WHATSAPP_SIGNATURE_HEADER = "x-hub-signature-256";

/** Dedicated verify token (NOT the app secret, NOT the access token). */
export const WHATSAPP_WEBHOOK_VERIFY_TOKEN_ENV = "WHATSAPP_WEBHOOK_VERIFY_TOKEN";
export const WHATSAPP_APP_SECRET_ENV = "WHATSAPP_APP_SECRET";

/** Path of the webhook route; the callback URL target in the Meta dashboard. */
export const WHATSAPP_WEBHOOK_PATH = "/api/public/whatsapp/webhook";

/** Largest webhook body read into memory before verifying. */
export const WHATSAPP_WEBHOOK_MAX_BODY_BYTES = 128 * 1024;

export type WhatsAppWebhookFailure =
  | "not_configured"
  | "missing_signature"
  | "invalid_signature"
  | "body_too_large"
  | "malformed_payload";

export type WhatsAppEnvBag = Record<string, string | undefined>;

function processEnv(): WhatsAppEnvBag {
  if (typeof process !== "undefined" && process.env) return process.env as WhatsAppEnvBag;
  return {};
}

function read(env: WhatsAppEnvBag, name: string): string {
  return (env[name] ?? "").trim();
}

/** Verify token, or null when unconfigured. Never logged, never returned. */
export function resolveWhatsAppVerifyToken(env: WhatsAppEnvBag = processEnv()): string | null {
  return read(env, WHATSAPP_WEBHOOK_VERIFY_TOKEN_ENV) || null;
}

/** App secret used as the HMAC key, or null when unconfigured. */
export function resolveWhatsAppAppSecret(env: WhatsAppEnvBag = processEnv()): string | null {
  return read(env, WHATSAPP_APP_SECRET_ENV) || null;
}

function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** `sha256=<hex>` over the raw body, keyed with the app secret. */
export function computeWhatsAppSignature(rawBody: string, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;
}

export interface WhatsAppSignatureCheck {
  valid: boolean;
  reason: WhatsAppWebhookFailure | null;
}

export function verifyWhatsAppSignature(input: {
  rawBody: string;
  signature: string | null;
  appSecret: string | null;
}): WhatsAppSignatureCheck {
  if (!input.appSecret) return { valid: false, reason: "not_configured" };
  if (!input.signature) return { valid: false, reason: "missing_signature" };
  const expected = computeWhatsAppSignature(input.rawBody, input.appSecret);
  return constantTimeEquals(expected, input.signature.trim())
    ? { valid: true, reason: null }
    : { valid: false, reason: "invalid_signature" };
}

export interface WhatsAppVerificationResult {
  ok: boolean;
  challenge: string | null;
  reason: "ok" | "not_configured" | "invalid_mode" | "invalid_token" | "missing_challenge";
}

/** GET handshake. Constant-time token comparison; the token is never echoed. */
export function verifyWhatsAppSubscription(input: {
  mode: string | null;
  token: string | null;
  challenge: string | null;
  verifyToken: string | null;
}): WhatsAppVerificationResult {
  if (!input.verifyToken) return { ok: false, challenge: null, reason: "not_configured" };
  if (input.mode !== "subscribe") return { ok: false, challenge: null, reason: "invalid_mode" };
  if (!input.token || !constantTimeEquals(input.token, input.verifyToken)) {
    return { ok: false, challenge: null, reason: "invalid_token" };
  }
  if (!input.challenge) return { ok: false, challenge: null, reason: "missing_challenge" };
  return { ok: true, challenge: input.challenge, reason: "ok" };
}

/** Provider vocabulary. Deliberately separate from the app DeliveryStatus. */
export type WhatsAppProviderStatus =
  "sent" | "delivered" | "read" | "failed" | "deleted" | "warning";

const PROVIDER_STATUSES: readonly string[] = [
  "sent",
  "delivered",
  "read",
  "failed",
  "deleted",
  "warning",
];

export interface WhatsAppStatusUpdate {
  wamid: string;
  status: WhatsAppProviderStatus;
  recipientId: string | null;
  statusAt: string | null;
  errorCode: number | null;
  errorTitle: string | null;
  errorMessage: string | null;
  errorDetails: string | null;
  conversationId: string | null;
  pricingCategory: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function toIso(value: unknown): string | null {
  const raw = typeof value === "number" ? value : Number(str(value) ?? NaN);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  // Meta sends epoch SECONDS.
  return new Date(raw * 1000).toISOString();
}

function parseError(entry: Record<string, unknown>): {
  code: number | null;
  title: string | null;
  message: string | null;
  details: string | null;
} {
  const first = asRecord(asArray(entry["errors"])[0]);
  if (!first) return { code: null, title: null, message: null, details: null };
  const codeRaw = first["code"];
  const code = typeof codeRaw === "number" ? codeRaw : Number(str(codeRaw) ?? NaN);
  const details = asRecord(first["error_data"]);
  return {
    code: Number.isFinite(code) ? code : null,
    title: str(first["title"]),
    message: str(first["message"]),
    details: details ? str(details["details"]) : str(first["details"]),
  };
}

/**
 * Extracts every statuses[] entry from a webhook body. Tolerant by design:
 * inbound messages, template-status updates, account alerts and malformed
 * payloads yield an empty list rather than an error.
 */
export function parseWhatsAppStatusUpdates(payload: unknown): WhatsAppStatusUpdate[] {
  const root = asRecord(payload);
  if (!root) return [];
  const updates: WhatsAppStatusUpdate[] = [];

  for (const entryRaw of asArray(root["entry"])) {
    const entry = asRecord(entryRaw);
    if (!entry) continue;
    for (const changeRaw of asArray(entry["changes"])) {
      const change = asRecord(changeRaw);
      if (!change) continue;
      if (str(change["field"]) !== null && change["field"] !== "messages") continue;
      const value = asRecord(change["value"]);
      if (!value) continue;
      for (const statusRaw of asArray(value["statuses"])) {
        const status = asRecord(statusRaw);
        if (!status) continue;
        const wamid = str(status["id"]);
        const name = str(status["status"])?.toLowerCase() ?? null;
        if (!wamid || !name || !PROVIDER_STATUSES.includes(name)) continue;
        const error = parseError(status);
        const conversation = asRecord(status["conversation"]);
        const pricing = asRecord(status["pricing"]);
        updates.push({
          wamid,
          status: name as WhatsAppProviderStatus,
          recipientId: str(status["recipient_id"]),
          statusAt: toIso(status["timestamp"]),
          errorCode: error.code,
          errorTitle: error.title,
          errorMessage: error.message,
          errorDetails: error.details,
          conversationId: conversation ? str(conversation["id"]) : null,
          pricingCategory: pricing ? str(pricing["category"]) : null,
        });
      }
    }
  }

  return updates;
}

/** Safe JSON parse for a verified raw body. */
export function parseWhatsAppWebhookBody(rawBody: string): unknown | null {
  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    return null;
  }
}
