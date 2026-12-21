// Phase 9.3 — PayU return (surl/furl) processing (server-only).
//
// Validation chain, in order; any failure stops before a state change:
//   1. required fields present
//   2. merchant key == configured key
//   3. reverse hash valid (constant-time, Phase 9.1 utility)
//   4. txnid -> existing PayU payment row (the ONLY link to a registration)
//   5. txnid matches the payment's current attempt; return token owns the payment
//   6. response amount == ChessManager amount (integer paise)
//   7. Verify Payment API agrees (status + amount)
// The state change itself goes through the existing atomic
// public.gateway_apply_payment_webhook (idempotent event claim, money re-check,
// monotonic transition, existing registration confirmation).

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  buildPayuTxnId,
  buildPayuVerifyRequest,
  parsePayuResponse,
  parsePayuCheckPaymentReply,
  parsePayuVerifyReply,
  payuAmountsEqual,
  payuFinalFailureReason,
  payuOutcome,
  resolvePayuReference,
  buildPayuCheckPaymentRequest,
  payuVerifyEndpoint,
  resolvePayuConfig,
  sanitizePayuFailureReason,
  verifyPayuResponse,
  type PayuConfig,
  type PayuOutcome,
  type PayuVerifiedTxn,
  type PayuClassifiedTxn,
  type PayuReferenceResolution,
  type PayuTxnState,
} from "@/lib/payment/payu";

import { REGISTRATION_PAYMENT_GATEWAY_COLUMNS } from "./payment.repo";
import type { RegistrationPaymentGatewayRow } from "./payment.types";

export const PAYU_EVENT_RETURN = "gateway_return";
export const PAYU_EVENT_WEBHOOK = "gateway_webhook";

/** Which PayU path delivered the response. Both converge on the same pipeline. */
export type PayuSource = "return" | "webhook";

export type PayuReturnResult =
  | "paid"
  | "failed"
  | "pending"
  | "duplicate"
  | "already_paid"
  | "stale_ignored"
  /** A second verified capture for an already-paid payment: refund review. */
  | "duplicate_capture"
  | "invalid_request"
  | "not_configured"
  | "wrong_key"
  | "invalid_hash"
  | "unknown_txn"
  | "ownership_mismatch"
  | "amount_mismatch"
  | "verify_failed"
  | "verify_disagreement"
  | "error";

export interface PayuReturnOutcome {
  result: PayuReturnResult;
  /** Public token of the registration that owns the payment, when known. */
  publicToken: string | null;
}

export interface ApplyArgs {
  txnid: string;
  eventId: string;
  /** Defaults to the browser-return event type. */
  eventType?: string;
  outcome: PayuOutcome;
  verified: boolean;
  failureCode: string | null;
  providerPaymentId: string | null;
  providerStatus: string | null;
  amount: string | null;
  failureReason: string | null;
  payload: Record<string, unknown>;
}

/**
 * The attempt-ledger row that owns a txnid (registration_payment_attempts).
 * Absent for payments created before the ledger existed (legacy path).
 */
export interface PayuLedgerAttempt {
  id: string;
  attempt: number;
  amount: string | number;
  currency: string;
}

export type PayuPaymentByTxn = RegistrationPaymentGatewayRow & {
  ledger_attempt?: PayuLedgerAttempt | null;
};

/** PostgREST / Postgres codes meaning "this table or function is not deployed yet". */
export function isMissingRelationError(error: { code?: string } | null | undefined): boolean {
  return !!error && ["42P01", "PGRST205", "PGRST202", "42883"].includes(error.code ?? "");
}

export interface PayuReturnDeps {
  env: Record<string, string | undefined>;
  loadPaymentByTxn(txnid: string): Promise<PayuPaymentByTxn | null>;
  loadPublicToken(registrationId: string): Promise<string | null>;
  verifyPayment(config: PayuConfig, txnid: string): Promise<unknown>;
  /** check_payment for one PayU transaction id. Optional: absent = unavailable. */
  checkPayment?(config: PayuConfig, mihpayid: string): Promise<unknown>;
  /** Records one verified PayU transaction (mihpayid) under its reference. */
  recordTransaction?(t: PayuTransactionRecord): Promise<void>;
  apply(args: ApplyArgs): Promise<Record<string, unknown>>;
  afterApply?(raw: Record<string, unknown>): Promise<void>;
  log?(event: string, data: Record<string, unknown>): void;
}

export interface PayuTransactionRecord {
  txnid: string;
  mihpayid: string;
  state: PayuTxnState;
  amount: string;
  source: string;
}

async function postPayu(config: PayuConfig, body: Record<string, string>): Promise<unknown> {
  const res = await fetch(payuVerifyEndpoint(config), {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`verify_http_${res.status}`);
  return res.json();
}

export function createPayuReturnDeps(supabase: SupabaseClient): PayuReturnDeps {
  return {
    env: process.env as Record<string, string | undefined>,
    async loadPaymentByTxn(txnid) {
      // 1. Attempt ledger: resolves current AND older attempts of a payment.
      const ledger = await supabase
        .from("registration_payment_attempts")
        .select("id, attempt, amount, currency, payment_id")
        .eq("provider", "payu")
        .eq("provider_order_id", txnid)
        .maybeSingle();
      if (ledger.error && !isMissingRelationError(ledger.error)) {
        throw new Error(ledger.error.message);
      }
      const att = ledger.error
        ? null
        : (ledger.data as (PayuLedgerAttempt & { payment_id: string }) | null);
      if (att) {
        const { data, error } = await supabase
          .from("registration_payments")
          .select(REGISTRATION_PAYMENT_GATEWAY_COLUMNS)
          .eq("id", att.payment_id)
          .eq("provider", "payu")
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return null;
        return {
          ...(data as unknown as RegistrationPaymentGatewayRow),
          ledger_attempt: {
            id: att.id,
            attempt: att.attempt,
            amount: att.amount,
            currency: att.currency,
          },
        };
      }
      // 2. Legacy: only the payment's current reference.
      const { data, error } = await supabase
        .from("registration_payments")
        .select(REGISTRATION_PAYMENT_GATEWAY_COLUMNS)
        .eq("provider", "payu")
        .eq("provider_order_id", txnid)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as RegistrationPaymentGatewayRow | null) ?? null;
    },
    async loadPublicToken(registrationId) {
      const { data, error } = await supabase
        .from("registrations")
        .select("public_token")
        .eq("id", registrationId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as { public_token: string } | null)?.public_token ?? null;
    },
    async verifyPayment(config, txnid) {
      return postPayu(config, buildPayuVerifyRequest(config, txnid));
    },
    async checkPayment(config, mihpayid) {
      return postPayu(config, buildPayuCheckPaymentRequest(config, mihpayid));
    },
    async recordTransaction(t) {
      const { error } = await supabase.rpc("payu_record_gateway_transaction", {
        _provider_order_id: t.txnid,
        _provider_payment_id: t.mihpayid,
        _state: t.state,
        _amount: Number(t.amount) || null,
        _source: t.source,
      });
      // Before the migration is applied the RPC is absent: keep old behaviour.
      if (error && !isMissingRelationError(error)) throw new Error(error.message);
    },
    async apply(args) {
      const { data, error } = await supabase.rpc("gateway_apply_payment_webhook", {
        _provider: "payu",
        _provider_order_id: args.txnid,
        _provider_event_id: args.eventId,
        _event_type: args.eventType ?? PAYU_EVENT_RETURN,
        _outcome: args.outcome,
        _provider_payment_id: args.providerPaymentId,
        _provider_status: args.providerStatus,
        _amount: args.amount === null ? null : Number(args.amount),
        _currency: "INR",
        _paid_at: null,
        _failure_reason: args.failureReason,
        _verified: args.verified,
        _failure_code: args.failureCode,
        _payload: args.payload,
      });
      if (error) throw new Error(error.message);
      return (data ?? {}) as Record<string, unknown>;
    },
    async afterApply(raw) {
      const { publishGatewayConfirmation } = await import("./cashfreeWebhook.server");
      await publishGatewayConfirmation(supabase, raw);
    },
    log(event, data) {
      console.info(`[payu.return] ${event}`, JSON.stringify(data));
    },
  };
}

/** Audit payload: identifiers and statuses only — no hash, key, salt, email or name. */
function auditPayload(
  source: PayuSource,
  txnid: string,
  response: {
    status: string;
    unmappedstatus: string | null;
    amount: string;
    mihpayid: string | null;
  },
  verified: PayuVerifiedTxn | null,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    source: source === "webhook" ? "payu_webhook" : "payu_return",
    txnid,
    mihpayid: response.mihpayid,
    response_status: response.status,
    response_unmappedstatus: response.unmappedstatus,
    response_amount: response.amount,
    verify_status: verified?.status ?? null,
    verify_unmappedstatus: verified?.unmappedstatus ?? null,
    verify_amount: verified?.amount ?? null,
    ...extra,
  };
}

/**
 * Phase 10 — maps the atomic RPC's result vocabulary onto the PayU result
 * union. The RPC also returns values the pipeline never produced itself
 * (unknown_order, currency_mismatch, verification_failed, unknown_outcome);
 * anything unrecognised becomes "error" so the webhook answers 503 and PayU
 * redelivers instead of the endpoint returning an undefined HTTP status.
 */
const DB_RESULTS: ReadonlySet<string> = new Set<PayuReturnResult>([
  "paid",
  "failed",
  "pending",
  "duplicate",
  "already_paid",
  "stale_ignored",
  "duplicate_capture",
]);

export function normalizePayuDbResult(value: unknown): PayuReturnResult {
  const v = typeof value === "string" ? value : "";
  if (DB_RESULTS.has(v)) return v as PayuReturnResult;
  switch (v) {
    case "unknown_order":
      return "unknown_txn";
    case "currency_mismatch":
    case "amount_mismatch":
      return "amount_mismatch";
    case "verification_failed":
      return "verify_failed";
    default:
      return "error";
  }
}

export async function processPayuReturn(
  body: Record<string, unknown>,
  returnToken: string | null,
  deps: PayuReturnDeps,
  source: PayuSource = "return",
): Promise<PayuReturnOutcome> {
  const log = deps.log ?? (() => {});
  const eventType = source === "webhook" ? PAYU_EVENT_WEBHOOK : PAYU_EVENT_RETURN;
  const { config } = resolvePayuConfig(deps.env);
  // Test or explicitly allowed live only; resolvePayuConfig refuses live
  // without PAYU_ALLOW_LIVE=true, so there is no silent live fallback.
  if (!config) {
    log("rejected", { reason: "not_configured" });
    return { result: "not_configured", publicToken: null };
  }

  const parsed = parsePayuResponse(body);
  if (!parsed.ok) {
    log("rejected", { reason: "invalid_request", missing: parsed.missing });
    return { result: "invalid_request", publicToken: null };
  }
  const r = parsed.response;

  if (r.key !== config.key) {
    log("rejected", { reason: "wrong_key", txnid: r.txnid });
    return { result: "wrong_key", publicToken: null };
  }

  const payment = await deps.loadPaymentByTxn(r.txnid);
  const hashOk = verifyPayuResponse(r, config.salt);

  if (!payment) {
    if (hashOk) {
      // Non-authoritative: no payment row exists, so nothing can be attached
      // or persisted (registration_payment_events requires a payment FK).
      // Emit a sanitized, structured security/reconciliation log instead —
      // identifiers only: no salt, hash, credentials, email, phone or payload.
      log("unknown_transaction", {
        provider: "payu",
        txnid: r.txnid,
        outcome: "unknown_transaction",
        at: new Date().toISOString(),
      });
    } else {
      log("rejected", { reason: "invalid_hash", txnid: r.txnid });
    }
    return { result: hashOk ? "unknown_txn" : "invalid_hash", publicToken: null };
  }
  const publicToken = await deps.loadPublicToken(payment.registration_id);

  const reject = async (
    result: PayuReturnResult,
    extra: Record<string, unknown> = {},
  ): Promise<PayuReturnOutcome> => {
    try {
      await deps.apply({
        txnid: r.txnid,
        // Webhook retries of the same rejected delivery collapse to one audit event.
        eventId:
          source === "webhook"
            ? `payu:wh:${r.txnid}:${result}:${r.mihpayid ?? "none"}`
            : `payu:${r.txnid}:${result}:${Date.now()}`,
        eventType,
        outcome: "pending",
        verified: false,
        failureCode: result,
        providerPaymentId: null,
        providerStatus: null,
        amount: null,
        failureReason: null,
        payload: auditPayload(source, r.txnid, r, null, extra),
      });
    } catch {
      log("audit_failed", { txnid: r.txnid, result });
    }
    log("rejected", { reason: result, txnid: r.txnid });
    return { result, publicToken };
  };

  if (!hashOk) return reject("invalid_hash");

  // Ownership. With the attempt ledger, any attempt of this payment is valid
  // (late results of older attempts must be reconciled, not dropped); the
  // txnid must still be the deterministic id of that payment + attempt.
  // Without a ledger row only the current attempt is accepted (legacy).
  const ledger = payment.ledger_attempt ?? null;
  let expectedTxn: string | null = null;
  try {
    expectedTxn = buildPayuTxnId(
      payment.id,
      ledger ? ledger.attempt : (payment.attempt_count ?? 1),
    );
  } catch {
    expectedTxn = null;
  }
  if (expectedTxn !== r.txnid || (returnToken !== null && returnToken !== publicToken)) {
    return reject("ownership_mismatch");
  }

  // Money: the attempt's locked amount, never the mutable fee.
  const expectedAmount = ledger ? ledger.amount : payment.amount;
  if (!payuAmountsEqual(r.amount, expectedAmount)) return reject("amount_mismatch");

  const responseOutcome = payuOutcome(r.status, r.unmappedstatus);

  // Server-to-server reconciliation. verify_payment reports only the LATEST
  // PayU transaction under this reference; when the callback names another
  // mihpayid (hosted-page retry), that transaction is verified on its own
  // with check_payment so neither result can hide the other.
  const records: PayuVerifiedTxn[] = [];
  let latest: PayuVerifiedTxn | null = null;
  let verifyError = false;
  try {
    latest = parsePayuVerifyReply(await deps.verifyPayment(config, r.txnid), r.txnid);
  } catch {
    verifyError = true;
  }
  if (latest) records.push(latest);

  let callbackVerified = !r.mihpayid || latest?.mihpayid === r.mihpayid;
  if (!callbackVerified && r.mihpayid && deps.checkPayment) {
    try {
      const own = parsePayuCheckPaymentReply(
        await deps.checkPayment(config, r.mihpayid),
        r.mihpayid,
        r.txnid,
      );
      if (own) {
        records.unshift(own);
        callbackVerified = true;
      }
    } catch {
      log("check_payment_error", { txnid: r.txnid, mihpayid: r.mihpayid });
    }
  }

  let outcome: PayuOutcome;
  let result: PayuReturnResult | null = null;
  let resolution: PayuReferenceResolution | null = null;
  if (records.length === 0) {
    // Cannot reconcile: never paid on the browser's word alone.
    outcome = "pending";
    result = "verify_failed";
    if (verifyError) log("verify_error", { txnid: r.txnid });
  } else {
    resolution = resolvePayuReference(records, expectedAmount);
    if (resolution.amountMismatches.length === records.length) {
      return reject("amount_mismatch", {
        verify_amount: resolution.amountMismatches[0]?.amount ?? null,
      });
    }
    outcome = resolution.outcome;
    if (outcome === "failed" && !callbackVerified) {
      // The latest transaction failed but the one this callback reports could
      // not be verified: not enough evidence to close the reference.
      outcome = "pending";
      result = "verify_disagreement";
    } else if (outcome === "pending" && responseOutcome !== "pending") {
      result = "verify_disagreement";
    }
  }

  if (deps.recordTransaction && resolution) {
    for (const t of resolution.transactions) {
      if (!t.mihpayid) continue;
      try {
        await deps.recordTransaction({
          txnid: r.txnid,
          mihpayid: t.mihpayid,
          state: t.state,
          amount: t.amount,
          source,
        });
      } catch {
        log("record_transaction_failed", { txnid: r.txnid });
      }
    }
  }

  const primary = resolution?.primary ?? null;
  const primaryMih = primary?.mihpayid ?? (callbackVerified ? r.mihpayid : null);
  const primaryState = primary?.state ?? null;
  const applyOne = async (
    o: PayuOutcome,
    txn: PayuClassifiedTxn | null,
    mih: string | null,
    note: string | null,
  ) => {
    // Distinct PayU results (outcome or mihpayid) are distinct events: an
    // earlier failure never makes a later verified success look like a duplicate.
    const raw = await deps.apply({
      txnid: r.txnid,
      eventId: `payu:${r.txnid}:${mih ?? "none"}:${o}`,
      eventType,
      outcome: o,
      verified: true,
      failureCode: null,
      providerPaymentId: mih,
      providerStatus: (txn
        ? (txn.unmappedstatus ?? txn.status)
        : (r.unmappedstatus ?? r.status)
      ).slice(0, 60),
      amount: o === "paid" ? (txn?.amount ?? r.amount) : null,
      failureReason:
        o === "failed"
          ? ((primaryState ? payuFinalFailureReason(primaryState) : null) ??
            sanitizePayuFailureReason(r.error) ??
            "PayU payment failed")
          : null,
      payload: auditPayload(source, r.txnid, r, latest, {
        ...(note ? { note } : {}),
        ...(mih && mih !== latest?.mihpayid ? { verified_mihpayid: mih } : {}),
        ...(txn ? { verified_state: txn.state } : {}),
      }),
    });
    if (deps.afterApply) {
      try {
        await deps.afterApply(raw);
      } catch {
        log("notify_failed", { txnid: r.txnid });
      }
    }
    return raw;
  };

  try {
    const raw = await applyOne(outcome, primary, primaryMih, result);
    const dbResult = normalizePayuDbResult(raw["result"]);
    let duplicateCaptures = 0;
    for (const extra of resolution?.extraSuccesses ?? []) {
      const extraRaw = await applyOne("paid", extra, extra.mihpayid, "additional_capture");
      if (extraRaw["result"] === "duplicate_capture") duplicateCaptures += 1;
    }
    log("applied", {
      source,
      txnid: r.txnid,
      paymentId: payment.id,
      attempt: ledger?.attempt ?? payment.attempt_count ?? null,
      lateAttempt: ledger ? ledger.attempt !== (payment.attempt_count ?? 1) : false,
      fromStatus: typeof raw["from_status"] === "string" ? raw["from_status"] : payment.status,
      toStatus: typeof raw["payment_status"] === "string" ? raw["payment_status"] : null,
      verifiedOutcome: records.length ? outcome : null,
      gatewayTransactions: resolution?.transactions.length ?? 0,
      additionalSuccesses: resolution?.extraSuccesses.length ?? 0,
      duplicateCaptures,
      result: dbResult,
      duplicate: dbResult === "duplicate",
    });
    return { result: result ?? dbResult, publicToken };
  } catch {
    log("apply_failed", { txnid: r.txnid });
    return { result: "error", publicToken };
  }
}
