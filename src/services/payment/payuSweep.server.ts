// Unattended PayU reconciliation sweep (server-only).
//
// Root cause of stale payments: a bounced/dropped PayU transaction sends no
// surl/furl return and often no webhook, and the status check previously ran
// only when the customer reopened checkout or pressed "Check payment status".
// This sweep runs the SAME status check (reconcilePayuAttempt) for open PayU
// payments that have been quiet for a while. It never writes directly; every
// change goes through the existing atomic settlement RPC.

import type { SupabaseClient } from "@supabase/supabase-js";

import { isMissingRelationError } from "./payuReturn.server";
import type { PayuAttemptRef, PayuReconcileState } from "./payuReconcile.server";

export const PAYU_SWEEP_MIN_AGE_MINUTES = 15;
export const PAYU_SWEEP_BATCH = 25;

export interface PayuSweepCandidate {
  paymentId: string;
  txnid: string;
  amount: string | number;
  attemptId: string | null;
}

export interface PayuSweepDeps {
  listCandidates(olderThan: Date, limit: number): Promise<PayuSweepCandidate[]>;
  reconcile(ref: PayuAttemptRef): Promise<PayuReconcileState>;
  now?(): Date;
}

export type PayuSweepSummary = Record<PayuReconcileState | "error", number> & { checked: number };

export async function sweepPayuPayments(deps: PayuSweepDeps): Promise<PayuSweepSummary> {
  const now = deps.now?.() ?? new Date();
  const olderThan = new Date(now.getTime() - PAYU_SWEEP_MIN_AGE_MINUTES * 60_000);
  const summary: PayuSweepSummary = {
    checked: 0,
    paid: 0,
    failed: 0,
    abandoned: 0,
    pending: 0,
    unavailable: 0,
    error: 0,
  };
  const candidates = await deps.listCandidates(olderThan, PAYU_SWEEP_BATCH);
  // Sequential on purpose: bounded load on PayU, and no two checks of one
  // payment race inside a sweep.
  for (const c of candidates) {
    summary.checked += 1;
    try {
      const state = await deps.reconcile({
        paymentId: c.paymentId,
        attemptId: c.attemptId,
        txnid: c.txnid,
        amount: c.amount,
      });
      summary[state] += 1;
    } catch {
      summary.error += 1;
    }
  }
  return summary;
}

export function createPayuSweepDeps(supabase: SupabaseClient): PayuSweepDeps {
  return {
    async listCandidates(olderThan, limit) {
      const { data, error } = await supabase
        .from("registration_payments")
        .select("id, provider_order_id, amount, attempt_count")
        .eq("provider", "payu")
        .in("status", ["submitted", "pending_verification"])
        .not("provider_order_id", "is", null)
        .lt("updated_at", olderThan.toISOString())
        .order("updated_at", { ascending: true })
        .limit(limit);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as {
        id: string;
        provider_order_id: string;
        amount: number;
        attempt_count: number | null;
      }[];
      const out: PayuSweepCandidate[] = [];
      for (const p of rows) {
        // Prefer the attempt's locked amount when the ledger exists.
        const att = await supabase
          .from("registration_payment_attempts")
          .select("id, amount")
          .eq("provider", "payu")
          .eq("provider_order_id", p.provider_order_id)
          .maybeSingle();
        if (att.error && !isMissingRelationError(att.error)) throw new Error(att.error.message);
        const a = att.error ? null : (att.data as { id: string; amount: number } | null);
        out.push({
          paymentId: p.id,
          txnid: p.provider_order_id,
          amount: a ? a.amount : p.amount,
          attemptId: a ? a.id : null,
        });
      }
      return out;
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
