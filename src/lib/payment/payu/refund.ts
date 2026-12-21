// Phase 11 — PayU refund adapter (pure parts; server-side use only).
//
// DOCUMENTED PayU behaviour (PayU "Refund Transaction API", command API):
//   POST https://info.payu.in/merchant/postservice.php?form=2   (production)
//   form: key, command=cancel_refund_transaction, var1=mihpayid,
//         var2=merchant refund token (unique, max 23 chars), var3=amount,
//         var5=refund callback URL (optional), hash
//   hash: sha512(key|command|var1|salt)   — the general command-API formula
//   reply: { status: 1, msg: "...queued...", request_id, mihpayid, error_code }
//          status 0 = rejected.
//   Status: command=check_action_status, var1=request_id, same hash formula.
//
// CHESSMANAGER-specific behaviour:
//   * the token is DERIVED from the Phase 8.1 idempotency key
//     (`CMR` + 20 hex of sha256(key)) so every retry of the same refund sends
//     the same token and PayU rejects a duplicate;
//   * an accepted ("queued") reply is `processing`, never `succeeded`;
//   * only check_action_status decides success/failure;
//   * a timeout / unreadable reply is `unknown` (reconcile, never re-issue).

import { createHash } from "crypto";

import {
  failedProviderRefund,
  providerRefundError,
  unknownProviderRefund,
  type ProviderRefundOutcome,
  type ProviderRefundRequest,
  type ProviderRefundResult,
} from "../refundProvider";
import type { PayuConfig, PayuEnv } from "./config";
import { payuSha512 } from "./hash";

export const PAYU_REFUND_COMMAND = "cancel_refund_transaction";
export const PAYU_REFUND_STATUS_COMMAND = "check_action_status";
export const PAYU_REFUND_TOKEN_MAX = 23;
/** Server-side opt-in. Without it no PayU refund request ever leaves the server. */
export const PAYU_REFUNDS_ENV = "PAYU_REFUNDS_ENABLED";

const MIHPAYID = /^[0-9]{5,30}$/;
const TOKEN = /^[A-Za-z0-9]{1,23}$/;

export function payuRefundsEnabled(env: PayuEnv): boolean {
  return (env[PAYU_REFUNDS_ENV] ?? "").trim().toLowerCase() === "true";
}

export function payuRefundEndpoint(config: PayuConfig): string {
  // PayU documents the command API on info.payu.in in production. PayU notes
  // refund APIs may not execute in the test environment.
  return config.mode === "live"
    ? "https://info.payu.in/merchant/postservice.php?form=2"
    : `${config.baseUrl}/merchant/postservice.php?form=2`;
}

/** Deterministic, <=23 chars, alphanumeric. Same key -> same token, always. */
export function payuRefundToken(idempotencyKey: string): string {
  const digest = createHash("sha256").update(idempotencyKey.trim(), "utf8").digest("hex");
  return `CMR${digest.slice(0, 20)}`;
}

export function buildPayuCommandHash(
  key: string,
  command: string,
  var1: string,
  salt: string,
): string {
  return payuSha512(`${key}|${command}|${var1}|${salt}`);
}

/** Integer paise -> "1500.00" without floating-point maths. */
export function paiseToRupeeString(minor: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new RangeError("invalid minor amount");
  const r = minor % 100;
  return `${Math.trunc(minor / 100)}.${r < 10 ? "0" : ""}${r}`;
}

export type PayuRefundRejection =
  | "MANUAL_PAYMENT"
  | "WRONG_PROVIDER"
  | "INVALID_PAYMENT_ID"
  | "INVALID_AMOUNT"
  | "UNSUPPORTED_CURRENCY"
  | "INVALID_IDEMPOTENCY_KEY";

const REJECTION_MESSAGES: Readonly<Record<PayuRefundRejection, string>> = Object.freeze({
  MANUAL_PAYMENT:
    "This payment was collected manually and cannot be refunded through PayU. Record a manual refund instead.",
  WRONG_PROVIDER: "The PayU refund adapter can only refund PayU payments.",
  INVALID_PAYMENT_ID: "A valid PayU payment ID is required to issue a refund.",
  INVALID_AMOUNT: "A refund needs a positive amount in whole paise.",
  UNSUPPORTED_CURRENCY: "PayU refunds are supported in INR only.",
  INVALID_IDEMPOTENCY_KEY: "The refund reference is missing.",
});

export function validatePayuRefundRequest(r: ProviderRefundRequest): PayuRefundRejection | null {
  if (r.method !== "gateway") return "MANUAL_PAYMENT";
  if (r.provider !== "payu") return "WRONG_PROVIDER";
  if (!MIHPAYID.test((r.providerPaymentId ?? "").trim())) return "INVALID_PAYMENT_ID";
  if (!Number.isSafeInteger(r.amount) || r.amount <= 0) return "INVALID_AMOUNT";
  if (r.currency.trim().toUpperCase() !== "INR") return "UNSUPPORTED_CURRENCY";
  if (!(r.idempotencyKey ?? "").trim()) return "INVALID_IDEMPOTENCY_KEY";
  return null;
}

export function payuRefundRejectionResult(
  r: ProviderRefundRequest,
  rejection: PayuRefundRejection,
): ProviderRefundResult {
  return failedProviderRefund(
    "payu",
    r.idempotencyKey,
    providerRefundError("invalid_request", REJECTION_MESSAGES[rejection], {
      providerCode: rejection,
    }),
  );
}

/** Form body for cancel_refund_transaction. Contains the hash, never the salt. */
export function buildPayuRefundForm(
  config: PayuConfig,
  r: ProviderRefundRequest,
  callbackUrl: string | null,
): Record<string, string> {
  const var1 = (r.providerPaymentId ?? "").trim();
  const form: Record<string, string> = {
    key: config.key,
    command: PAYU_REFUND_COMMAND,
    var1,
    var2: payuRefundToken(r.idempotencyKey),
    var3: paiseToRupeeString(r.amount),
    hash: buildPayuCommandHash(config.key, PAYU_REFUND_COMMAND, var1, config.salt),
  };
  if (callbackUrl) form["var5"] = callbackUrl;
  return form;
}

function s(v: unknown): string {
  return v === null || v === undefined ? "" : String(v).trim();
}

/** Normalizes the cancel_refund_transaction reply. Never `succeeded`. */
export function normalizePayuRefundReply(
  r: ProviderRefundRequest,
  reply: unknown,
): ProviderRefundResult {
  if (!reply || typeof reply !== "object" || Array.isArray(reply)) {
    return unknownProviderRefund(
      "payu",
      r.idempotencyKey,
      providerRefundError("unknown_error", "PayU returned an unreadable response.", {
        retryable: true,
      }),
    );
  }
  const o = reply as Record<string, unknown>;
  const status = s(o["status"]);
  const msg = s(o["msg"]).toLowerCase();
  const code = s(o["error_code"]) || null;
  const requestId = s(o["request_id"]) || null;

  if (status === "1" && requestId) {
    return {
      provider: "payu",
      outcome: "processing",
      providerRefundId: requestId,
      providerStatus: "QUEUED",
      idempotencyKey: r.idempotencyKey,
      error: null,
    };
  }
  if (status === "1") {
    // Accepted without a request id: cannot reconcile safely by id.
    return unknownProviderRefund(
      "payu",
      r.idempotencyKey,
      providerRefundError("unknown_error", "PayU accepted the refund without a reference.", {
        providerCode: code,
        retryable: false,
      }),
    );
  }
  if (status === "0") {
    const errCode = /token/.test(msg)
      ? "duplicate_refund"
      : /amount/.test(msg)
        ? "amount_mismatch"
        : /hash|key|authenticat/.test(msg)
          ? "authentication_error"
          : "not_refundable";
    return failedProviderRefund(
      "payu",
      r.idempotencyKey,
      providerRefundError(errCode, "PayU refused the refund request.", { providerCode: code }),
      "REJECTED",
    );
  }
  return unknownProviderRefund(
    "payu",
    r.idempotencyKey,
    providerRefundError("unknown_error", "PayU returned an unexpected response.", {
      providerCode: code,
      retryable: true,
    }),
  );
}

export function payuRefundThrownResult(r: ProviderRefundRequest): ProviderRefundResult {
  return unknownProviderRefund(
    "payu",
    r.idempotencyKey,
    providerRefundError(
      "provider_unavailable",
      "PayU did not answer in time. The refund may still have been accepted — reconcile it before trying again.",
      { retryable: true },
    ),
  );
}

/* ------------------------------ Status / reconcile ------------------------ */

export function buildPayuRefundStatusForm(
  config: PayuConfig,
  requestId: string,
): Record<string, string> {
  return {
    key: config.key,
    command: PAYU_REFUND_STATUS_COMMAND,
    var1: requestId,
    hash: buildPayuCommandHash(config.key, PAYU_REFUND_STATUS_COMMAND, requestId, config.salt),
  };
}

export function normalizePayuRefundStatus(raw: string | null | undefined): ProviderRefundOutcome {
  const v = s(raw).toLowerCase();
  if (v === "success" || v === "successful") return "succeeded";
  if (v === "failure" || v === "failed" || v === "cancelled") return "failed";
  return "processing";
}

export interface PayuRefundStatusRecord {
  requestId: string;
  status: string;
  outcome: ProviderRefundOutcome;
  mihpayid: string | null;
  token: string | null;
  amount: string | null;
  bankArn: string | null;
}

/** Finds the record for `requestId` in a check_action_status reply (nested maps). */
export function parsePayuRefundStatusReply(
  reply: unknown,
  requestId: string,
): PayuRefundStatusRecord | null {
  if (!reply || typeof reply !== "object") return null;
  const visit = (node: unknown, depth: number): Record<string, unknown> | null => {
    if (!node || typeof node !== "object" || depth > 3) return null;
    const o = node as Record<string, unknown>;
    const rid = s(o["request_id"]);
    if (typeof o["status"] === "string" && (!rid || rid === requestId)) return o;
    for (const v of Object.values(o)) {
      const found = visit(v, depth + 1);
      if (found) return found;
    }
    return null;
  };
  const details = (reply as Record<string, unknown>)["transaction_details"];
  const scoped =
    details && typeof details === "object"
      ? ((details as Record<string, unknown>)[requestId] ?? null)
      : null;
  const rec = visit(scoped, 0);
  if (!rec) return null;
  const status = s(rec["status"]);
  return {
    requestId,
    status,
    outcome: normalizePayuRefundStatus(status),
    mihpayid: s(rec["mihpayid"]) || null,
    token: s(rec["token"]) || null,
    amount: s(rec["amount"] ?? rec["amt"]) || null,
    bankArn: s(rec["bank_arn"]) || null,
  };
}

/* ------------------------------ Callback ---------------------------------- */

export function isPayuRefundCallback(body: Record<string, unknown>): boolean {
  return s(body["action"]).toLowerCase() === "refund";
}

export interface PayuRefundCallback {
  key: string;
  requestId: string;
  token: string;
  mihpayid: string;
  merchantTxnId: string;
  amount: string;
  status: string;
}

export function parsePayuRefundCallback(body: Record<string, unknown>): PayuRefundCallback | null {
  const c: PayuRefundCallback = {
    key: s(body["key"]),
    requestId: s(body["request_id"]),
    token: s(body["token"]),
    mihpayid: s(body["mihpayid"]),
    merchantTxnId: s(body["merchantTxnId"]),
    amount: s(body["amt"]),
    status: s(body["status"]),
  };
  if (!c.key || !c.requestId || !TOKEN.test(c.token) || !MIHPAYID.test(c.mihpayid)) return null;
  if (!c.merchantTxnId || !c.amount) return null;
  return c;
}

export interface ExpectedPayuRefund {
  merchantKey: string;
  idempotencyKey: string;
  providerPaymentId: string | null;
  providerOrderId: string | null;
  amountMinor: number;
}

export type PayuRefundCallbackMismatch =
  "wrong_key" | "token_mismatch" | "payment_mismatch" | "transaction_mismatch" | "amount_mismatch";

function toPaise(v: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const [a, b = ""] = v.split(".");
  return Number(a) * 100 + Number((b + "00").slice(0, 2));
}

export function matchPayuRefundCallback(
  c: PayuRefundCallback,
  e: ExpectedPayuRefund,
): PayuRefundCallbackMismatch | null {
  if (c.key !== e.merchantKey) return "wrong_key";
  if (c.token !== payuRefundToken(e.idempotencyKey)) return "token_mismatch";
  if (c.mihpayid !== (e.providerPaymentId ?? "")) return "payment_mismatch";
  if (c.merchantTxnId !== (e.providerOrderId ?? "")) return "transaction_mismatch";
  if (toPaise(c.amount) !== e.amountMinor) return "amount_mismatch";
  return null;
}
