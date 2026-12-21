// Phase 9.4 — PayU payment webhook (server-to-server reconciliation).
//
// The webhook is a second delivery path for the SAME PayU response the browser
// return carries. It runs through the exact Phase 9.3 pipeline
// (processPayuReturn with source "webhook"): merchant key, reverse hash
// (constant-time), txnid -> payment (never a registration id from the payload),
// current-attempt check, integer-paise amount check, Verify Payment API, then the
// atomic gateway_apply_payment_webhook RPC (idempotent event claim, monotonic
// state machine, existing registration confirmation).
//
// Success event ids are `payu:<txnid>:<mihpayid>:<outcome>` on BOTH paths, so a
// webhook and a browser return for the same payment dedupe against each other
// in whichever order they arrive.

import {
  createPayuReturnDeps,
  processPayuReturn,
  type PayuReturnDeps,
  type PayuReturnResult,
} from "./payuReturn.server";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface PayuWebhookResponse {
  status: number;
  body: { result: PayuReturnResult };
}

/**
 * HTTP mapping. 2xx = processed or permanently unprocessable (a retry cannot
 * change the answer). 5xx = transient (Verify API unreachable, DB error) so
 * PayU redelivers and the payment stays eligible for reconciliation.
 */
export function payuWebhookHttpStatus(result: PayuReturnResult): number {
  switch (result) {
    case "paid":
    case "failed":
    case "pending":
    case "duplicate":
    case "already_paid":
    case "stale_ignored":
    case "duplicate_capture":
    case "unknown_txn":
    case "amount_mismatch":
    case "ownership_mismatch":
    case "verify_disagreement":
      return 200;
    case "invalid_request":
      return 400;
    case "wrong_key":
    case "invalid_hash":
      return 401;
    case "verify_failed":
    case "not_configured":
    case "error":
    default:
      return 503;
  }
}

export function createPayuWebhookDeps(supabase: SupabaseClient): PayuReturnDeps {
  return {
    ...createPayuReturnDeps(supabase),
    log(event, data) {
      console.info(`[payu.webhook] ${event}`, JSON.stringify(data));
    },
  };
}

export async function processPayuWebhook(
  body: Record<string, unknown>,
  deps: PayuReturnDeps,
): Promise<PayuWebhookResponse> {
  let result: PayuReturnResult;
  try {
    // No return token: the webhook has no browser context. Ownership is
    // established solely by txnid -> payment -> current attempt.
    ({ result } = await processPayuReturn(body, null, deps, "webhook"));
  } catch {
    deps.log?.("processing_failed", {});
    result = "error";
  }
  return { status: payuWebhookHttpStatus(result), body: { result } };
}
