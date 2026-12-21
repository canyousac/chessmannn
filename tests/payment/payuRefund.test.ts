import { describe, expect, it, vi } from "vitest";

import {
  PAYMENT_PROVIDERS,
  providerSupportsRefunds,
  refundActionView,
  type ProviderRefundRequest,
} from "@/lib/payment";
import {
  buildPayuCommandHash,
  buildPayuRefundForm,
  createPayuRefundDriver,
  matchPayuRefundCallback,
  normalizePayuRefundReply,
  parsePayuRefundCallback,
  parsePayuRefundStatusReply,
  payuRefundEndpoint,
  payuRefundToken,
  payuSha512,
  validatePayuRefundRequest,
} from "@/lib/payment/payu";
import { validateCashfreeRefundRequest } from "@/lib/payment/cashfree/refund";
import { executeRefund } from "@/services/payment/refund.server";
import {
  processPayuRefundCallback,
  type PayuRefundCallbackDeps,
  type PayuRefundRow,
} from "@/services/payment/payuRefund.server";

const KEY = "cm_11111111-1111-4111-8111-111111111111_r1";
const CFG = {
  mode: "live" as const,
  baseUrl: "https://secure.payu.in",
  key: "MKEY",
  salt: "SALT",
  merchantId: null,
};
const ENV = {
  PAYU_MODE: "live",
  PAYU_ALLOW_LIVE: "true",
  PAYU_KEY: "MKEY",
  PAYU_SALT: "SALT",
  PAYU_REFUNDS_ENABLED: "true",
};

function req(over: Partial<ProviderRefundRequest> = {}): ProviderRefundRequest {
  return {
    provider: "payu",
    method: "gateway",
    providerOrderId: "CMTXN123",
    providerPaymentId: "403993715531234567",
    refundId: "r-1",
    amount: 150000,
    currency: "INR",
    idempotencyKey: KEY,
    reason: "Withdrawn",
    ...over,
  };
}

function fakeFetch(reply: unknown, status = 200) {
  return vi.fn(
    async () => new Response(JSON.stringify(reply), { status }),
  ) as unknown as typeof fetch;
}

describe("PayU refund capability & routing", () => {
  it("declares refund capability for PayU and keeps Cashfree enabled", () => {
    expect(providerSupportsRefunds("payu")).toBe(true);
    expect(providerSupportsRefunds("cashfree")).toBe(true);
    expect(providerSupportsRefunds("qr_upi")).toBe(false);
    expect(PAYMENT_PROVIDERS.payu.available).toBe(false);
  });
  it("PayU adapter refuses Cashfree and manual payments; Cashfree adapter refuses PayU", () => {
    expect(validatePayuRefundRequest(req({ provider: "cashfree" }))).toBe("WRONG_PROVIDER");
    expect(validatePayuRefundRequest(req({ provider: "qr_upi", method: "upi_qr" }))).toBe(
      "MANUAL_PAYMENT",
    );
    expect(validateCashfreeRefundRequest(req())).toBe("WRONG_PROVIDER");
  });
  it("organizer action is available for approved PayU, not for manual", () => {
    const base = { status: "approved" as const, amount: 150000, currency: "INR" };
    expect(
      refundActionView({ ...base, provider: "payu", method: "gateway" } as never, [], {
        authorized: true,
      }).state,
    ).toBe("available");
    expect(
      refundActionView({ ...base, provider: "qr_upi", method: "upi_qr" } as never, [], {
        authorized: true,
      }).state,
    ).toBe("manual_payment");
    expect(
      refundActionView({ ...base, provider: "payu", method: "gateway" } as never, [], {
        authorized: false,
      }).state,
    ).toBe("not_authorized");
    expect(
      refundActionView(
        { ...base, provider: "payu", method: "gateway" } as never,
        [{ amount: 150000, status: "succeeded" }],
        { authorized: true },
      ).state,
    ).toBe("fully_refunded");
  });
});

describe("PayU refund request", () => {
  it("token is deterministic, <=23 chars, stable across retries", () => {
    const t = payuRefundToken(KEY);
    expect(t).toHaveLength(23);
    expect(t).toMatch(/^[A-Za-z0-9]+$/);
    expect(payuRefundToken(KEY)).toBe(t);
    expect(payuRefundToken(KEY.replace("_r1", "_r2"))).not.toBe(t);
  });
  it("uses sha512(key|command|var1|salt) and never sends the salt", () => {
    const form = buildPayuRefundForm(CFG, req(), "https://x.app/cb");
    expect(form.hash).toBe(payuSha512("MKEY|cancel_refund_transaction|403993715531234567|SALT"));
    expect(form).toMatchObject({
      command: "cancel_refund_transaction",
      var1: "403993715531234567",
      var3: "1500.00",
      var5: "https://x.app/cb",
    });
    expect(Object.values(form).join("|")).not.toContain("SALT");
    expect(buildPayuCommandHash("a", "b", "c", "d")).toBe(payuSha512("a|b|c|d"));
    expect(payuRefundEndpoint(CFG)).toBe("https://info.payu.in/merchant/postservice.php?form=2");
  });
  it("rejects invalid payment id, amount and currency", () => {
    expect(validatePayuRefundRequest(req({ providerPaymentId: null }))).toBe("INVALID_PAYMENT_ID");
    expect(validatePayuRefundRequest(req({ providerPaymentId: "abc" }))).toBe("INVALID_PAYMENT_ID");
    expect(validatePayuRefundRequest(req({ amount: 0 }))).toBe("INVALID_AMOUNT");
    expect(validatePayuRefundRequest(req({ amount: 10.5 }))).toBe("INVALID_AMOUNT");
    expect(validatePayuRefundRequest(req({ currency: "USD" }))).toBe("UNSUPPORTED_CURRENCY");
  });
  it("queued reply is processing (never succeeded)", () => {
    const r = normalizePayuRefundReply(req(), {
      status: 1,
      msg: "Refund Request Queued",
      request_id: "999",
    });
    expect(r.outcome).toBe("processing");
    expect(r.providerRefundId).toBe("999");
  });
  it("status 0 is failed; duplicate token maps to duplicate_refund", () => {
    expect(normalizePayuRefundReply(req(), { status: 0, msg: "Invalid amount" }).error?.code).toBe(
      "amount_mismatch",
    );
    const d = normalizePayuRefundReply(req(), { status: 0, msg: "Token already used" });
    expect(d.outcome).toBe("failed");
    expect(d.error?.code).toBe("duplicate_refund");
  });
  it("invalid provider response is unknown", () => {
    expect(normalizePayuRefundReply(req(), null).outcome).toBe("unknown");
    expect(normalizePayuRefundReply(req(), { foo: 1 }).outcome).toBe("unknown");
    expect(normalizePayuRefundReply(req(), { status: 1 }).outcome).toBe("unknown");
  });
});

describe("PayU refund driver", () => {
  it("successful request sends one POST and reuses the token on retry", async () => {
    const f = fakeFetch({ status: 1, msg: "queued", request_id: "777" });
    const d = createPayuRefundDriver({ env: ENV, fetchImpl: f, log: () => {} });
    const a = await d.refund(req());
    const b = await d.refund(req());
    expect(a.outcome).toBe("processing");
    const bodies = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.map(
      (c) => new URLSearchParams(String(c[1].body)).get("var2"),
    );
    expect(bodies[0]).toBe(bodies[1]);
    expect(b.idempotencyKey).toBe(KEY);
  });
  it("timeout after acceptance is unknown (reconcile, not failure)", async () => {
    const f = vi.fn(async () => {
      throw new Error("timeout");
    }) as unknown as typeof fetch;
    const r = await createPayuRefundDriver({ env: ENV, fetchImpl: f, log: () => {} }).refund(req());
    expect(r.outcome).toBe("unknown");
  });
  it("disabled without PAYU_REFUNDS_ENABLED and makes no network call", async () => {
    const f = fakeFetch({});
    const r = await createPayuRefundDriver({
      env: { ...ENV, PAYU_REFUNDS_ENABLED: "" },
      fetchImpl: f,
      log: () => {},
    }).refund(req());
    expect(r.outcome).toBe("failed");
    expect(f).not.toHaveBeenCalled();
  });
  it("logs never contain salt or hash", async () => {
    const lines: string[] = [];
    const d = createPayuRefundDriver({
      env: ENV,
      fetchImpl: fakeFetch({ status: 1, request_id: "1" }),
      log: (e, x) => lines.push(e + JSON.stringify(x)),
    });
    await d.refund(req());
    expect(lines.join()).not.toMatch(/SALT|MKEY|hash/);
  });
  it("status reconciliation parses check_action_status", async () => {
    const reply = {
      status: 1,
      transaction_details: {
        "777": {
          "777": {
            mihpayid: "403993715531234567",
            status: "success",
            amount: "1500.00",
            token: payuRefundToken(KEY),
          },
        },
      },
    };
    expect(parsePayuRefundStatusReply(reply, "777")?.outcome).toBe("succeeded");
    expect(parsePayuRefundStatusReply({ transaction_details: {} }, "777")).toBeNull();
    const rec = await createPayuRefundDriver({
      env: ENV,
      fetchImpl: fakeFetch(reply),
      log: () => {},
    }).checkStatus("777");
    expect(rec?.outcome).toBe("succeeded");
  });
});

describe("workflow integration", () => {
  function supa(reservation: Record<string, unknown>) {
    const rpc = vi.fn(async (name: string) =>
      name === "organizer_request_refund"
        ? { data: reservation, error: null }
        : { data: {}, error: null },
    );
    return { rpc } as never as import("@supabase/supabase-js").SupabaseClient & { rpc: typeof rpc };
  }
  const reservation = {
    created: true,
    refund_id: "r-1",
    payment_id: "p-1",
    status: "requested",
    amount: "1500.00",
    currency: "INR",
    attempt: 1,
    provider: "payu",
    method: "gateway",
    idempotency_key: KEY,
    provider_refund_id: null,
    provider_order_id: "CMTXN123",
    provider_payment_id: "403993715531234567",
    remaining_amount: "1500.00",
  };
  const input = { paymentId: "p-1", amountMinor: 150000, currency: "INR", reason: "x" };

  it("routes PayU payment to the PayU executor and records processing", async () => {
    const s = supa(reservation);
    const refund = vi.fn(async () =>
      normalizePayuRefundReply(req(), { status: 1, request_id: "9" }),
    );
    const out = await executeRefund(s, input, {
      resolveExecutor: async (p) => (p === "payu" ? { provider: "payu", refund } : null),
    });
    expect(out.status).toBe("processing");
    expect(refund).toHaveBeenCalledTimes(1);
    const recorded = (
      s.rpc as unknown as { mock: { calls: [string, Record<string, unknown>][] } }
    ).mock.calls.find((c) => c[0] === "organizer_record_refund_result");
    expect(recorded?.[1]._status).toBe("processing");
    // original payment status is never written by the workflow
    expect(
      (s.rpc as unknown as { mock: { calls: [string][] } }).mock.calls.map((c) => c[0]),
    ).not.toContain("gateway_apply_payment_webhook");
  });
  it("duplicate / concurrent request replays without a second provider call", async () => {
    const refund = vi.fn();
    const out = await executeRefund(
      supa({ ...reservation, created: false, status: "processing" }),
      input,
      { resolveExecutor: async () => ({ provider: "payu", refund }) },
    );
    expect(out.replayed).toBe(true);
    expect(refund).not.toHaveBeenCalled();
  });
  it("unauthorized / over-balance / already refunded are refused by the locked RPC", async () => {
    for (const msg of [
      "REFUND_NOT_AUTHORIZED",
      "REFUND_AMOUNT_EXCEEDS_REMAINING",
      "REFUND_ALREADY_PROCESSING",
    ]) {
      const s = { rpc: vi.fn(async () => ({ data: null, error: { message: msg } })) } as never;
      await expect(
        executeRefund(s, input, { resolveExecutor: async () => null }),
      ).rejects.toBeTruthy();
    }
  });
});

describe("PayU refund callback", () => {
  const row: PayuRefundRow = {
    id: "r-1",
    status: "processing",
    amount: "1500.00",
    provider: "payu",
    provider_refund_id: "777",
    provider_idempotency_key: KEY,
    payment: { provider_order_id: "CMTXN123", provider_payment_id: "403993715531234567" },
  };
  const body = {
    action: "refund",
    key: "MKEY",
    request_id: "777",
    token: payuRefundToken(KEY),
    mihpayid: "403993715531234567",
    merchantTxnId: "CMTXN123",
    amt: "1500.00",
    status: "success",
  };
  function deps(over: Partial<PayuRefundCallbackDeps> = {}, r: PayuRefundRow | null = row) {
    const record = vi.fn(async () => {});
    return {
      record,
      d: {
        merchantKey: "MKEY",
        findRefundByRequestId: async () => r,
        checkStatus: async () => ({
          requestId: "777",
          status: "success",
          outcome: "succeeded" as const,
          mihpayid: null,
          token: payuRefundToken(KEY),
          amount: "1500.00",
          bankArn: null,
        }),
        record,
        ...over,
      },
    };
  }
  it("records success only after status API confirms", async () => {
    const { d, record } = deps();
    expect(await processPayuRefundCallback(body, d)).toBe("recorded");
    expect(record).toHaveBeenCalledWith("r-1", "succeeded", "777", "SUCCESS");
  });
  it("invalid, mismatched and unknown callbacks never record", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ ...body, token: "" }, "invalid_request"],
      [{ ...body, amt: "1400.00" }, "mismatch"],
      [{ ...body, token: payuRefundToken("other") }, "mismatch"],
      [{ ...body, merchantTxnId: "OTHER" }, "mismatch"],
      [{ ...body, key: "EVIL" }, "mismatch"],
    ];
    for (const [b, want] of cases) {
      const { d, record } = deps();
      expect(await processPayuRefundCallback(b, d)).toBe(want);
      expect(record).not.toHaveBeenCalled();
    }
    const u = deps({}, null);
    expect(await processPayuRefundCallback(body, u.d)).toBe("unknown_refund");
    expect(u.record).not.toHaveBeenCalled();
  });
  it("duplicate callback is idempotent", async () => {
    const { d, record } = deps({}, { ...row, status: "succeeded" });
    expect(await processPayuRefundCallback(body, d)).toBe("duplicate");
    expect(record).not.toHaveBeenCalled();
  });
  it("pending status stays processing", async () => {
    const { d, record } = deps({
      checkStatus: async () => ({
        requestId: "777",
        status: "queued",
        outcome: "processing",
        mihpayid: null,
        token: null,
        amount: null,
        bankArn: null,
      }),
    });
    expect(await processPayuRefundCallback(body, d)).toBe("still_processing");
    expect(record).not.toHaveBeenCalled();
  });
  it("helpers", () => {
    const c = parsePayuRefundCallback(body)!;
    expect(
      matchPayuRefundCallback(c, {
        merchantKey: "MKEY",
        idempotencyKey: KEY,
        providerPaymentId: "1",
        providerOrderId: "CMTXN123",
        amountMinor: 150000,
      }),
    ).toBe("payment_mismatch");
  });
});
