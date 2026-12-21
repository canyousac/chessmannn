// Production wiring for the PayU status check (server-only).
import type { SupabaseClient } from "@supabase/supabase-js";

import { createPayuReturnDeps, isMissingRelationError } from "./payuReturn.server";
import type { CloseAttemptResult, PayuReconcileDeps } from "./payuReconcile.server";

export function createPayuReconcileDeps(supabase: SupabaseClient): PayuReconcileDeps {
  const base = createPayuReturnDeps(supabase);
  return {
    env: base.env,
    verifyPayment: base.verifyPayment,
    checkPayment: base.checkPayment,
    recordTransaction: base.recordTransaction,
    async listKnownTransactions(txnid) {
      const ids = new Set<string>();
      const txns = await supabase
        .from("registration_payment_gateway_transactions")
        .select("provider_payment_id")
        .eq("provider", "payu")
        .eq("provider_order_id", txnid)
        .limit(20);
      if (txns.error && !isMissingRelationError(txns.error)) throw new Error(txns.error.message);
      for (const r of (txns.data ?? []) as { provider_payment_id: string }[]) {
        ids.add(r.provider_payment_id);
      }
      // Pre-migration fallback: mihpayids recorded in the audit events.
      const ev = await supabase
        .from("registration_payment_events")
        .select("payload")
        .eq("provider", "payu")
        .eq("payload->>txnid", txnid)
        .limit(50);
      if (ev.error) throw new Error(ev.error.message);
      for (const r of (ev.data ?? []) as { payload: Record<string, unknown> | null }[]) {
        const m = r.payload?.["mihpayid"];
        if (typeof m === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(m)) ids.add(m);
      }
      return [...ids];
    },
    apply: base.apply,
    afterApply: base.afterApply,
    async closeAttempt(attemptId, evidence) {
      const { data, error } = await supabase.rpc("gateway_close_unpaid_attempt", {
        _attempt_id: attemptId,
        _evidence: evidence,
      });
      if (error) throw new Error(error.message);
      const r = (data as { result?: string } | null)?.result;
      return (["closed", "refused", "already_paid", "unknown_attempt"] as const).includes(
        r as CloseAttemptResult,
      )
        ? (r as CloseAttemptResult)
        : "refused";
    },
    log(event, data) {
      console.info(`[payu.reconcile] ${event}`, JSON.stringify(data));
    },
  };
}
