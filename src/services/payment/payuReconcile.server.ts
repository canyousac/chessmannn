// PayU server-side status check for ONE checkout attempt (server-only).
//
// Used before ChessManager would hand the same attempt to PayU again, and by
// the status page "check payment status" action. Rules:
//   * Only PayU's Verify Payment API is evidence. Browser state never is.
//   * Verified success/failure goes through the same atomic settlement RPC and
//     the same event-id format as the return/webhook path, so a status check
//     and a webhook for the same PayU result collapse to one event.
//   * A timeout, HTTP error or malformed reply is "unavailable": nothing closes.
//   * An explicit PayU "Not Found" may close the attempt ONLY through the
//     database rule (gateway_close_unpaid_attempt), which also enforces the
//     provisional checkout-expiry window and current-attempt checks.

import {
  isPayuVerifyNotFound,
  parsePayuCheckPaymentReply,
  parsePayuVerifyReply,
  payuFinalFailureReason,
  resolvePayuConfig,
  resolvePayuReference,
  type PayuClassifiedTxn,
  type PayuConfig,
  type PayuOutcome,
  type PayuVerifiedTxn,
} from "@/lib/payment/payu";

import {
  normalizePayuDbResult,
  type ApplyArgs,
  type PayuTransactionRecord,
} from "./payuReturn.server";

export const PAYU_EVENT_RECONCILE = "gateway_reconcile";

export type PayuReconcileState =
  /** PayU confirmed capture; payment is (now) paid. */
  | "paid"
  /** PayU confirmed failure; a new attempt may be started. */
  | "failed"
  /** PayU has no record and the database rule closed the attempt. */
  | "abandoned"
  /** PayU says in progress, or closing was refused: keep waiting. */
  | "pending"
  /** PayU could not be reached / answered unusably: keep waiting. */
  | "unavailable";

export interface PayuAttemptRef {
  paymentId: string;
  attemptId: string | null;
  txnid: string;
  /** Locked amount of THIS attempt. */
  amount: string | number;
}

export type CloseAttemptResult = "closed" | "refused" | "already_paid" | "unknown_attempt";

export interface PayuReconcileDeps {
  env: Record<string, string | undefined>;
  verifyPayment(config: PayuConfig, txnid: string): Promise<unknown>;
  /** check_payment for one PayU transaction id (mihpayid). */
  checkPayment?(config: PayuConfig, mihpayid: string): Promise<unknown>;
  /** Every mihpayid already seen under this merchant reference. */
  listKnownTransactions?(txnid: string): Promise<string[]>;
  recordTransaction?(t: PayuTransactionRecord): Promise<void>;
  apply(args: ApplyArgs): Promise<Record<string, unknown>>;
  afterApply?(raw: Record<string, unknown>): Promise<void>;
  closeAttempt(attemptId: string, evidence: "not_found"): Promise<CloseAttemptResult>;
  log?(event: string, data: Record<string, unknown>): void;
}

export async function reconcilePayuAttempt(
  ref: PayuAttemptRef,
  deps: PayuReconcileDeps,
): Promise<PayuReconcileState> {
  const log = deps.log ?? (() => {});
  const { config } = resolvePayuConfig(deps.env);
  if (!config) return "unavailable";

  let reply: unknown;
  try {
    reply = await deps.verifyPayment(config, ref.txnid);
  } catch {
    log("reconcile_unavailable", { txnid: ref.txnid, paymentId: ref.paymentId });
    return "unavailable";
  }

  const verified = parsePayuVerifyReply(reply, ref.txnid);
  if (!verified) {
    if (isPayuVerifyNotFound(reply, ref.txnid) && ref.attemptId) {
      let closed: CloseAttemptResult;
      try {
        closed = await deps.closeAttempt(ref.attemptId, "not_found");
      } catch {
        log("reconcile_close_failed", { txnid: ref.txnid });
        return "unavailable";
      }
      log("reconcile_not_found", { txnid: ref.txnid, paymentId: ref.paymentId, closed });
      if (closed === "closed") return "abandoned";
      if (closed === "already_paid") return "paid";
      return "pending";
    }
    log("reconcile_unusable_reply", { txnid: ref.txnid });
    return "unavailable";
  }

  // verify_payment reports only the latest PayU transaction (mihpayid) under
  // the reference. Re-check every other mihpayid we have seen for it, so a
  // success hidden behind a later failure is never lost.
  const records: PayuVerifiedTxn[] = [verified];
  let incomplete = false;
  if (deps.listKnownTransactions && deps.checkPayment) {
    let known: string[] = [];
    try {
      known = await deps.listKnownTransactions(ref.txnid);
    } catch {
      incomplete = true;
    }
    for (const mih of known.filter((m) => m !== verified.mihpayid).slice(0, 10)) {
      try {
        const own = parsePayuCheckPaymentReply(
          await deps.checkPayment(config, mih),
          mih,
          ref.txnid,
        );
        if (own) records.push(own);
        else incomplete = true;
      } catch {
        incomplete = true;
      }
    }
  }

  const resolution = resolvePayuReference(records, ref.amount);
  if (deps.recordTransaction) {
    for (const t of resolution.transactions) {
      if (!t.mihpayid) continue;
      try {
        await deps.recordTransaction({
          txnid: ref.txnid,
          mihpayid: t.mihpayid,
          state: t.state,
          amount: t.amount,
          source: "reconcile",
        });
      } catch {
        log("record_transaction_failed", { txnid: ref.txnid });
      }
    }
  }
  if (resolution.amountMismatches.length > 0 && resolution.outcome !== "paid") {
    // Never settle on a mismatched amount; leave for manual review.
    log("reconcile_amount_mismatch", { txnid: ref.txnid, paymentId: ref.paymentId });
    return "pending";
  }
  const outcome = resolution.outcome;
  if (outcome === "pending" || (outcome === "failed" && incomplete)) {
    log("reconcile_pending", { txnid: ref.txnid, paymentId: ref.paymentId, incomplete });
    return "pending";
  }

  const applyOne = async (txn: PayuClassifiedTxn, o: PayuOutcome) =>
    deps.apply({
      txnid: ref.txnid,
      // Same id format as payuReturn.server: webhook + status check dedupe.
      eventId: `payu:${ref.txnid}:${txn.mihpayid ?? "none"}:${o}`,
      eventType: PAYU_EVENT_RECONCILE,
      outcome: o,
      verified: true,
      failureCode: null,
      providerPaymentId: txn.mihpayid,
      providerStatus: (txn.unmappedstatus ?? txn.status).slice(0, 60),
      amount: o === "paid" ? txn.amount : null,
      failureReason:
        o === "failed"
          ? (payuFinalFailureReason(txn.state) ?? "Payment was not completed at PayU")
          : null,
      payload: {
        source: "payu_reconcile",
        txnid: ref.txnid,
        mihpayid: txn.mihpayid,
        verify_status: txn.status,
        verify_unmappedstatus: txn.unmappedstatus,
        verify_amount: txn.amount,
        verified_state: txn.state,
        gateway_transactions: resolution.transactions.length,
      },
    });

  const primary = resolution.primary as PayuClassifiedTxn;
  let raw: Record<string, unknown>;
  try {
    raw = await applyOne(primary, outcome);
  } catch {
    log("reconcile_apply_failed", { txnid: ref.txnid });
    return "unavailable";
  }
  if (deps.afterApply) {
    try {
      await deps.afterApply(raw);
    } catch {
      log("notify_failed", { txnid: ref.txnid });
    }
  }
  let duplicateCaptures = 0;
  for (const extra of resolution.extraSuccesses) {
    try {
      const extraRaw = await applyOne(extra, "paid");
      if (extraRaw["result"] === "duplicate_capture") duplicateCaptures += 1;
      if (deps.afterApply) await deps.afterApply(extraRaw);
    } catch {
      log("reconcile_apply_failed", { txnid: ref.txnid, mihpayid: extra.mihpayid });
    }
  }
  const db = String(raw["result"] ?? "");
  const result = normalizePayuDbResult(db);
  log("reconcile_applied", {
    txnid: ref.txnid,
    paymentId: ref.paymentId,
    outcome,
    gatewayTransactions: resolution.transactions.length,
    duplicateCaptures,
    result: db === "duplicate_capture" ? "duplicate_capture" : result,
  });
  if (db === "duplicate_capture") return "paid";
  if (result === "paid" || result === "already_paid") return "paid";
  if (result === "failed") return "failed";
  if (result === "duplicate") return outcome === "paid" ? "paid" : "failed";
  if (result === "stale_ignored") return "pending";
  return "unavailable";
}
