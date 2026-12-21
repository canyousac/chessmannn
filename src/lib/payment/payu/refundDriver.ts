// Phase 11 — PayU refund executor (the single HTTP boundary for PayU refunds).
// Server-side only. Injectable fetch so tests never touch the network.

import type {
  ProviderRefundExecutor,
  ProviderRefundRequest,
  ProviderRefundResult,
} from "../refundProvider";
import { providerRefundError, failedProviderRefund } from "../refundProvider";
import { resolvePayuConfig, type PayuConfig, type PayuEnv } from "./config";
import {
  buildPayuRefundForm,
  buildPayuRefundStatusForm,
  normalizePayuRefundReply,
  parsePayuRefundStatusReply,
  payuRefundEndpoint,
  payuRefundRejectionResult,
  payuRefundsEnabled,
  payuRefundThrownResult,
  payuRefundToken,
  validatePayuRefundRequest,
  type PayuRefundStatusRecord,
} from "./refund";

export interface PayuRefundDriverOptions {
  env?: PayuEnv;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  callbackUrl?: string | null;
  log?: (event: string, data: Record<string, unknown>) => void;
}

export interface PayuRefundDriver extends ProviderRefundExecutor {
  readonly provider: "payu";
  checkStatus(requestId: string): Promise<PayuRefundStatusRecord | null>;
}

async function postForm(
  fetchImpl: typeof fetch,
  url: string,
  form: Record<string, string>,
  timeoutMs: number,
): Promise<unknown> {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status >= 500) throw new Error(`payu_http_${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function createPayuRefundDriver(opts: PayuRefundDriverOptions = {}): PayuRefundDriver {
  const env = opts.env ?? (process.env as PayuEnv);
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const log = opts.log ?? ((e, d) => console.info(`[payu.refund] ${e}`, JSON.stringify(d)));

  const config = (): PayuConfig | null => resolvePayuConfig(env).config;

  return {
    provider: "payu",
    async refund(request: ProviderRefundRequest): Promise<ProviderRefundResult> {
      const rejection = validatePayuRefundRequest(request);
      if (rejection) return payuRefundRejectionResult(request, rejection);
      const cfg = config();
      if (!cfg || !payuRefundsEnabled(env)) {
        return failedProviderRefund(
          "payu",
          request.idempotencyKey,
          providerRefundError(
            "authentication_error",
            "PayU refunds are not enabled on this server.",
          ),
        );
      }
      const token = payuRefundToken(request.idempotencyKey);
      let result: ProviderRefundResult;
      try {
        const reply = await postForm(
          fetchImpl,
          payuRefundEndpoint(cfg),
          buildPayuRefundForm(cfg, request, opts.callbackUrl ?? null),
          timeoutMs,
        );
        result = normalizePayuRefundReply(request, reply);
      } catch {
        result = payuRefundThrownResult(request);
      }
      // Sanitized: no key, salt, hash or raw payload.
      log("refund_requested", {
        provider: "payu",
        refund_id: request.refundId,
        token,
        request_id: result.providerRefundId,
        outcome: result.outcome,
        at: new Date().toISOString(),
      });
      return result;
    },
    async checkStatus(requestId: string) {
      const cfg = config();
      if (!cfg || !payuRefundsEnabled(env)) return null;
      const reply = await postForm(
        fetchImpl,
        payuRefundEndpoint(cfg),
        buildPayuRefundStatusForm(cfg, requestId),
        timeoutMs,
      );
      const rec = parsePayuRefundStatusReply(reply, requestId);
      log("refund_status_checked", {
        provider: "payu",
        request_id: requestId,
        status: rec?.status ?? null,
        outcome: rec?.outcome ?? null,
      });
      return rec;
    },
  };
}
