// Phase 9.3 — PayU Hosted Checkout response parsing + Verify Payment API helpers.
//
// Pure and server-side only. Reuses the Phase 9.1 hash utility for the reverse
// hash; the Verify Payment API hash (key|command|var1|salt) reuses the same
// SHA-512 primitive exported from hash.ts.

import { payuSha512, verifyPayuResponseHash, type PayuResponseHashFields } from "./hash";
import type { PayuConfig } from "./config";

export const PAYU_REQUIRED_RESPONSE_FIELDS = [
  "status",
  "txnid",
  "amount",
  "productinfo",
  "firstname",
  "email",
  "key",
  "hash",
] as const;

export interface PayuResponse extends PayuResponseHashFields {
  hash: string;
  mihpayid: string | null;
  unmappedstatus: string | null;
  error: string | null;
}

export type PayuParseResult =
  { ok: true; response: PayuResponse } | { ok: false; missing: readonly string[] };

function str(v: unknown): string {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return typeof v === "string" ? v : "";
}

/** Parses a PayU POST body (form fields). UDFs stay "" when absent. */
export function parsePayuResponse(body: Record<string, unknown>): PayuParseResult {
  const missing = PAYU_REQUIRED_RESPONSE_FIELDS.filter((f) => str(body[f]).trim() === "");
  if (missing.length > 0) return { ok: false, missing };
  return {
    ok: true,
    response: {
      status: str(body["status"]).trim(),
      txnid: str(body["txnid"]).trim(),
      amount: str(body["amount"]).trim(),
      productinfo: str(body["productinfo"]),
      firstname: str(body["firstname"]),
      email: str(body["email"]),
      key: str(body["key"]).trim(),
      hash: str(body["hash"]).trim(),
      udf1: str(body["udf1"]),
      udf2: str(body["udf2"]),
      udf3: str(body["udf3"]),
      udf4: str(body["udf4"]),
      udf5: str(body["udf5"]),
      additionalCharges: str(body["additionalCharges"]).trim() || null,
      mihpayid: str(body["mihpayid"]).trim() || null,
      unmappedstatus: str(body["unmappedstatus"]).trim() || null,
      error: str(body["error_Message"] ?? body["error"]).trim() || null,
    },
  };
}

export function verifyPayuResponse(response: PayuResponse, salt: string): boolean {
  return verifyPayuResponseHash(response, salt, response.hash);
}

export type PayuOutcome = "paid" | "failed" | "pending";

/**
 * Detailed PayU state for one gateway transaction (one mihpayid).
 *   success   - captured; money taken
 *   failure   - final failure (status failure/failed, unmapped failed)
 *   bounced   - final: customer never completed / timed out (E408)
 *   dropped   - final: customer left the hosted page
 *   cancelled - final: customer cancelled (userCancelled)
 *   pending   - PayU says still in progress (pending/in progress/initiated/auth)
 *   unknown   - anything else; never treated as final
 */
export type PayuTxnState =
  "success" | "failure" | "bounced" | "dropped" | "cancelled" | "pending" | "unknown";

const PAYU_FINAL_FAILURE_UNMAPPED: Record<string, PayuTxnState> = {
  failed: "failure",
  failure: "failure",
  bounced: "bounced",
  dropped: "dropped",
  usercancelled: "cancelled",
  cancelled: "cancelled",
  cancel: "cancelled",
};

const PAYU_PENDING_WORDS = new Set([
  "pending",
  "in progress",
  "inprogress",
  "initiated",
  "auth",
  "authorized",
  "authorised",
]);

export function classifyPayuStatus(status: string, unmapped: string | null): PayuTxnState {
  const s = status.trim().toLowerCase();
  const u = (unmapped ?? "").trim().toLowerCase();
  if (s === "success") {
    if (u === "" || u === "captured") return "success";
    return PAYU_PENDING_WORDS.has(u) ? "pending" : "unknown";
  }
  if (s === "failure" || s === "failed") {
    // A failure status is final; unmapped only refines the reason.
    return PAYU_FINAL_FAILURE_UNMAPPED[u] ?? "failure";
  }
  // Some replies carry the final word only in unmappedstatus.
  if (
    !PAYU_PENDING_WORDS.has(s) &&
    u in PAYU_FINAL_FAILURE_UNMAPPED &&
    u !== "failed" &&
    u !== "failure"
  ) {
    return PAYU_FINAL_FAILURE_UNMAPPED[u];
  }
  if (PAYU_PENDING_WORDS.has(s) || PAYU_PENDING_WORDS.has(u)) return "pending";
  return "unknown";
}

/** Maps PayU status/unmappedstatus to the existing gateway outcome vocabulary. */
export function payuOutcome(status: string, unmapped: string | null): PayuOutcome {
  const state = classifyPayuStatus(status, unmapped);
  if (state === "success") return "paid";
  if (state === "pending" || state === "unknown") return "pending";
  return "failed";
}

/** Short persisted reason for a final non-success state (no gateway free text). */
export function payuFinalFailureReason(state: PayuTxnState): string | null {
  switch (state) {
    case "bounced":
      return "Payment timed out at PayU";
    case "dropped":
      return "Payment was abandoned at PayU";
    case "cancelled":
      return "Payment was cancelled at PayU";
    case "failure":
      return "Payment was not completed at PayU";
    default:
      return null;
  }
}

/** Exact 2-decimal money comparison using integer paise (no float equality). */
export function toPaise(amount: string | number): number | null {
  const text = typeof amount === "number" ? amount.toFixed(2) : amount.trim();
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

export function payuAmountsEqual(a: string | number, b: string | number): boolean {
  const x = toPaise(a);
  const y = toPaise(b);
  return x !== null && y !== null && x === y;
}

// --- Verify Payment API ----------------------------------------------------

export const PAYU_VERIFY_COMMAND = "verify_payment";

export function payuVerifyEndpoint(config: PayuConfig): string {
  // PayU serves Verify Payment on a separate host in production.
  return config.mode === "live"
    ? "https://info.payu.in/merchant/postservice.php?form=2"
    : `${config.baseUrl}/merchant/postservice?form=2`;
}

export function buildPayuVerifyHash(key: string, txnid: string, salt: string): string {
  return payuSha512(`${key}|${PAYU_VERIFY_COMMAND}|${txnid}|${salt}`);
}

/** Form body for the Verify Payment API. Never contains the salt. */
export function buildPayuVerifyRequest(config: PayuConfig, txnid: string): Record<string, string> {
  return {
    key: config.key,
    command: PAYU_VERIFY_COMMAND,
    var1: txnid,
    hash: buildPayuVerifyHash(config.key, txnid, config.salt),
  };
}

export interface PayuVerifiedTxn {
  status: string;
  unmappedstatus: string | null;
  amount: string;
  mihpayid: string | null;
}

/** Extracts the transaction record for `txnid` from a verify_payment reply. */
export function parsePayuVerifyReply(reply: unknown, txnid: string): PayuVerifiedTxn | null {
  if (!reply || typeof reply !== "object") return null;
  const details = (reply as Record<string, unknown>)["transaction_details"];
  if (!details || typeof details !== "object") return null;
  const t = (details as Record<string, unknown>)[txnid];
  if (!t || typeof t !== "object") return null;
  const r = t as Record<string, unknown>;
  if (str(r["txnid"]) && str(r["txnid"]) !== txnid) return null;
  const status = str(r["status"]).trim();
  if (!status || status.toLowerCase() === "not found") return null;
  return {
    status,
    unmappedstatus: str(r["unmappedstatus"]).trim() || null,
    amount: str(r["amt"] ?? r["transaction_amount"]).trim(),
    mihpayid: str(r["mihpayid"]).trim() || null,
  };
}

// --- Check Payment API (one gateway transaction by mihpayid) ---------------
//
// verify_payment returns ONE record per merchant reference: the latest PayU
// transaction. PayU's hosted checkout can create several transactions
// (mihpayids) under the same reference when the customer retries on PayU's
// page, so a success under an earlier mihpayid is invisible to it. check_payment
// verifies one specific mihpayid server-to-server.

export const PAYU_CHECK_COMMAND = "check_payment";

export function buildPayuCheckPaymentRequest(
  config: PayuConfig,
  mihpayid: string,
): Record<string, string> {
  return {
    key: config.key,
    command: PAYU_CHECK_COMMAND,
    var1: mihpayid,
    hash: payuSha512(`${config.key}|${PAYU_CHECK_COMMAND}|${mihpayid}|${config.salt}`),
  };
}

/**
 * Extracts the record for `mihpayid` from a check_payment reply, and only when
 * it belongs to `txnid`. Anything else (wrong reference, malformed) is null.
 */
export function parsePayuCheckPaymentReply(
  reply: unknown,
  mihpayid: string,
  txnid: string,
): PayuVerifiedTxn | null {
  if (!reply || typeof reply !== "object") return null;
  const t = (reply as Record<string, unknown>)["transaction_details"];
  if (!t || typeof t !== "object" || Array.isArray(t)) return null;
  const r = t as Record<string, unknown>;
  if (str(r["mihpayid"]).trim() !== mihpayid) return null;
  if (str(r["txnid"]).trim() !== txnid) return null;
  const status = str(r["status"]).trim();
  if (!status || status.toLowerCase() === "not found") return null;
  return {
    status,
    unmappedstatus: str(r["unmappedstatus"]).trim() || null,
    amount: str(r["amt"] ?? r["amount"] ?? r["transaction_amount"]).trim(),
    mihpayid,
  };
}

/**
 * True ONLY when PayU answered a well-formed verify_payment reply that
 * explicitly says it has no record of `txnid` ("Not Found"). Timeouts,
 * malformed replies and any other status are NOT treated as "not found".
 */
export function isPayuVerifyNotFound(reply: unknown, txnid: string): boolean {
  if (!reply || typeof reply !== "object") return false;
  const details = (reply as Record<string, unknown>)["transaction_details"];
  if (!details || typeof details !== "object") return false;
  const t = (details as Record<string, unknown>)[txnid];
  if (!t || typeof t !== "object") return false;
  return (
    str((t as Record<string, unknown>)["status"])
      .trim()
      .toLowerCase() === "not found"
  );
}

/**
 * Bounded, allow-listed failure text for persistence. Gateway free text is
 * reduced to safe characters and 120 chars; never stored raw.
 */
export function sanitizePayuFailureReason(text: string | null | undefined): string | null {
  const cleaned = (text ?? "")
    .replace(/[^A-Za-z0-9 _.,:()-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned === "" ? null : cleaned;
}
