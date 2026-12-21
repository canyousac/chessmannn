// Phase 11 — PayU refund callback + reconciliation (server-only).
//
// A PayU refund callback is treated as a TRIGGER, never as proof: it must match
// an existing refund row (by request_id) on merchant key, token, mihpayid,
// merchant txnid and amount, and then PayU's check_action_status API decides
// the outcome. Unknown callbacks never create refund rows.

import type { SupabaseClient } from "@supabase/supabase-js";

import { isTerminalProviderRefundOutcome, toMinorUnits } from "@/lib/payment";
import {
  createPayuRefundDriver,
  matchPayuRefundCallback,
  parsePayuRefundCallback,
  payuRefundToken,
  resolvePayuConfig,
  type PayuRefundStatusRecord,
} from "@/lib/payment/payu";

export type PayuRefundCallbackResult =
  | "recorded"
  | "still_processing"
  | "duplicate"
  | "unknown_refund"
  | "mismatch"
  | "status_disagreement"
  | "invalid_request"
  | "not_configured"
  | "error";

export interface PayuRefundRow {
  id: string;
  status: string;
  amount: string | number;
  provider: string;
  provider_refund_id: string | null;
  provider_idempotency_key: string;
  payment: { provider_order_id: string | null; provider_payment_id: string | null } | null;
}

export interface PayuRefundCallbackDeps {
  merchantKey: string | null;
  findRefundByRequestId(requestId: string): Promise<PayuRefundRow | null>;
  checkStatus(requestId: string): Promise<PayuRefundStatusRecord | null>;
  record(
    refundId: string,
    status: "succeeded" | "failed",
    requestId: string,
    providerStatus: string,
  ): Promise<void>;
  log?(event: string, data: Record<string, unknown>): void;
}

export async function processPayuRefundCallback(
  body: Record<string, unknown>,
  deps: PayuRefundCallbackDeps,
): Promise<PayuRefundCallbackResult> {
  const log = deps.log ?? (() => {});
  if (!deps.merchantKey) return "not_configured";
  const cb = parsePayuRefundCallback(body);
  if (!cb) return "invalid_request";

  const refund = await deps.findRefundByRequestId(cb.requestId);
  if (!refund || refund.provider !== "payu") {
    log("refund_callback_unknown", { request_id: cb.requestId });
    return "unknown_refund";
  }
  const mismatch = matchPayuRefundCallback(cb, {
    merchantKey: deps.merchantKey,
    idempotencyKey: refund.provider_idempotency_key,
    providerPaymentId: refund.payment?.provider_payment_id ?? null,
    providerOrderId: refund.payment?.provider_order_id ?? null,
    amountMinor: toMinorUnits(refund.amount),
  });
  if (mismatch) {
    log("refund_callback_mismatch", { refund_id: refund.id, reason: mismatch });
    return "mismatch";
  }
  if (refund.status === "succeeded" || refund.status === "failed") return "duplicate";

  const rec = await deps.checkStatus(cb.requestId);
  if (!rec) return "error";
  if (rec.token && rec.token !== payuRefundToken(refund.provider_idempotency_key)) {
    return "status_disagreement";
  }
  if (!isTerminalProviderRefundOutcome(rec.outcome)) return "still_processing";
  await deps.record(
    refund.id,
    rec.outcome as "succeeded" | "failed",
    cb.requestId,
    rec.status.toUpperCase(),
  );
  log("refund_callback_recorded", {
    refund_id: refund.id,
    request_id: cb.requestId,
    outcome: rec.outcome,
  });
  return "recorded";
}

export function payuRefundCallbackHttpStatus(result: PayuRefundCallbackResult): number {
  switch (result) {
    case "invalid_request":
      return 400;
    case "not_configured":
    case "error":
      return 503;
    default:
      return 200;
  }
}

export function createPayuRefundCallbackDeps(supabase: SupabaseClient): PayuRefundCallbackDeps {
  const driver = createPayuRefundDriver();
  return {
    merchantKey: resolvePayuConfig().config?.key ?? null,
    async findRefundByRequestId(requestId) {
      const { data, error } = await supabase
        .from("registration_payment_refunds")
        .select(
          "id, status, amount, provider, provider_refund_id, provider_idempotency_key, payment:registration_payments(provider_order_id, provider_payment_id)",
        )
        .eq("provider", "payu")
        .eq("provider_refund_id", requestId)
        .maybeSingle();
      if (error) throw new Error("refund_lookup_failed");
      return (data as unknown as PayuRefundRow | null) ?? null;
    },
    checkStatus: (requestId) => driver.checkStatus(requestId),
    async record(refundId, status, requestId, providerStatus) {
      const { error } = await supabase.rpc("gateway_record_refund_result", {
        _refund_id: refundId,
        _status: status,
        _provider_refund_id: requestId,
        _provider_status: providerStatus,
      });
      if (error) throw new Error("refund_record_failed");
    },
    log(event, data) {
      console.info(`[payu.refund] ${event}`, JSON.stringify(data));
    },
  };
}
