import { readFileSync } from "fs";
import { describe, expect, it, vi } from "vitest";

import {
  buildPayuTxnId,
  buildPayuVerifyHash,
  buildPayuVerifyRequest,
  generatePayuResponseHash,
  parsePayuResponse,
  payuAmountsEqual,
  payuOutcome,
  resolvePayuConfig,
} from "@/lib/payment/payu";
import {
  processPayuReturn,
  type ApplyArgs,
  type PayuReturnDeps,
} from "@/services/payment/payuReturn.server";
import { PAYMENT_PROVIDERS } from "@/lib/payment/providers";

const KEY = "merchKEY";
const SALT = "superSALTvalue";
const PAYMENT_ID = "0123456789abcdef0123456789abcdef";
const TXN = buildPayuTxnId(PAYMENT_ID, 1);
const TOKEN = "a".repeat(32);
const env = { PAYU_KEY: KEY, PAYU_SALT: SALT };

function body(over: Record<string, string> = {}) {
  const f = {
    key: KEY,
    txnid: TXN,
    amount: "100.00",
    productinfo: "Open 2026",
    firstname: "Asha",
    email: "asha@example.com",
    status: "success",
    unmappedstatus: "captured",
    mihpayid: "403993715",
    udf1: "",
    ...over,
  };
  return { ...f, hash: over["hash"] ?? generatePayuResponseHash(f, SALT) };
}

function verifyReply(status = "success", amt = "100.00", unmapped = "captured") {
  return {
    status: 1,
    transaction_details: {
      [TXN]: { txnid: TXN, status, amt, unmappedstatus: unmapped, mihpayid: "403993715" },
    },
  };
}

function deps(over: Partial<PayuReturnDeps> = {}) {
  const applied: ApplyArgs[] = [];
  const seen = new Set<string>();
  let paid = false;
  const d: PayuReturnDeps = {
    env,
    loadPaymentByTxn: async (t) =>
      t === TXN
        ? ({
            id: PAYMENT_ID,
            registration_id: "reg-1",
            organization_id: "org-1",
            provider: "payu",
            amount: "100.00",
            currency: "INR",
            status: "pending_verification",
            attempt_count: 1,
            provider_order_id: TXN,
          } as never)
        : null,
    loadPublicToken: async () => TOKEN,
    verifyPayment: vi.fn(async () => verifyReply()),
    apply: vi.fn(async (a: ApplyArgs) => {
      applied.push(a);
      if (seen.has(a.eventId)) return { result: "duplicate" };
      seen.add(a.eventId);
      if (!a.verified) return { result: "verification_failed" };
      if (a.outcome === "paid") {
        if (paid) return { result: "already_paid" };
        paid = true;
        return { result: "paid", registration_confirmed: true };
      }
      return { result: a.outcome };
    }),
    ...over,
  };
  return { d, applied };
}

describe("PayU response parsing + hashing", () => {
  it("1. accepts a valid reverse hash and marks paid", async () => {
    const { d, applied } = deps();
    const r = await processPayuReturn(body(), TOKEN, d);
    expect(r).toEqual({ result: "paid", publicToken: TOKEN });
    expect(applied[0]!.outcome).toBe("paid");
    expect(applied[0]!.verified).toBe(true);
  });
  it("2. rejects an invalid hash without marking paid", async () => {
    const { d, applied } = deps();
    const r = await processPayuReturn(body({ hash: "f".repeat(128) }), TOKEN, d);
    expect(r.result).toBe("invalid_hash");
    expect(applied.every((a) => !a.verified)).toBe(true);
    expect(d.verifyPayment).not.toHaveBeenCalled();
  });
  it("3. rejects missing required fields", async () => {
    const { d } = deps();
    const b: Record<string, string> = body();
    delete b["hash"];
    expect(parsePayuResponse(b).ok).toBe(false);
    expect((await processPayuReturn(b, TOKEN, d)).result).toBe("invalid_request");
  });
  it("4. unknown txnid updates nothing", async () => {
    const { d, applied } = deps();
    const r = await processPayuReturn(body({ txnid: "CMdeadbeefA1" }), TOKEN, d);
    expect(r.result).toBe("unknown_txn");
    expect(applied).toHaveLength(0);
  });
  it("4b. unknown txnid is non-authoritative but safely observable", async () => {
    const logs: Array<{ event: string; data: Record<string, unknown> }> = [];
    const { d, applied } = deps({
      log: (event, data) => logs.push({ event, data }),
    });
    const r = await processPayuReturn(body({ txnid: "CMdeadbeefA1" }), TOKEN, d);
    expect(r).toEqual({ result: "unknown_txn", publicToken: null });
    // Cannot change payment state, confirm a registration, or attach to a payment.
    expect(applied).toHaveLength(0);
    expect(d.verifyPayment).not.toHaveBeenCalled();
    // Safely observable via one sanitized structured log entry.
    const entry = logs.find((l) => l.event === "unknown_transaction");
    expect(entry).toBeDefined();
    expect(entry!.data).toMatchObject({
      provider: "payu",
      txnid: "CMdeadbeefA1",
      outcome: "unknown_transaction",
    });
    expect(typeof entry!.data["at"]).toBe("string");
    const serialized = JSON.stringify(logs);
    for (const forbidden of [SALT, "asha@example.com", "hash", "payload"]) {
      expect(serialized).not.toContain(forbidden);
    }
  });
  it("5. wrong merchant key is rejected", async () => {
    const { d, applied } = deps();
    expect((await processPayuReturn(body({ key: "other" }), TOKEN, d)).result).toBe("wrong_key");
    expect(applied).toHaveLength(0);
  });
  it("6. amount mismatch never marks paid", async () => {
    const { d, applied } = deps();
    expect((await processPayuReturn(body({ amount: "1.00" }), TOKEN, d)).result).toBe(
      "amount_mismatch",
    );
    expect(applied.some((a) => a.outcome === "paid")).toBe(false);
    expect(payuAmountsEqual("100", "100.00")).toBe(true);
    expect(payuAmountsEqual("100.001", "100.00")).toBe(false);
  });
});

describe("PayU discounted payment verification", () => {
  it("accepts the saved discounted amount from both the return and PayU verification", async () => {
    const { d, applied } = deps({
      loadPaymentByTxn: async () =>
        ({
          id: PAYMENT_ID,
          registration_id: "reg-1",
          organization_id: "org-1",
          provider: "payu",
          amount: "250.00",
          original_amount: "300.00",
          coupon_discount: "50.00",
          coupon_code: "SAVE50",
          currency: "INR",
          status: "pending_verification",
          attempt_count: 1,
          provider_order_id: TXN,
        }) as never,
      verifyPayment: vi.fn(async () => verifyReply("success", "250.00")),
    });

    const result = await processPayuReturn(body({ amount: "250.00" }), TOKEN, d);

    expect(result.result).toBe("paid");
    expect(d.verifyPayment).toHaveBeenCalledWith(expect.anything(), TXN);
    expect(applied[0]).toMatchObject({ outcome: "paid", verified: true, amount: "250.00" });
  });

  it("rejects the original undiscounted amount from the provider", async () => {
    const { d, applied } = deps({
      loadPaymentByTxn: async () =>
        ({
          id: PAYMENT_ID,
          registration_id: "reg-1",
          organization_id: "org-1",
          provider: "payu",
          amount: "250.00",
          original_amount: "300.00",
          coupon_discount: "50.00",
          coupon_code: "SAVE50",
          currency: "INR",
          status: "pending_verification",
          attempt_count: 1,
          provider_order_id: TXN,
        }) as never,
      verifyPayment: vi.fn(async () => verifyReply("success", "300.00")),
    });

    const result = await processPayuReturn(body({ amount: "250.00" }), TOKEN, d);

    expect(result.result).toBe("amount_mismatch");
    expect(applied.some((entry) => entry.outcome === "paid" && entry.verified)).toBe(false);
  });
});

describe("PayU outcomes", () => {
  it("7/8/9. maps success, failure and pending", () => {
    expect(payuOutcome("success", "captured")).toBe("paid");
    expect(payuOutcome("failure", "userCancelled")).toBe("failed");
    expect(payuOutcome("pending", null)).toBe("pending");
    expect(payuOutcome("success", "auth")).toBe("pending");
  });
  it("8. failed response + failed verify -> failed", async () => {
    const { d, applied } = deps({
      verifyPayment: async () => verifyReply("failure", "100.00", "failed"),
    });
    const r = await processPayuReturn(
      body({ status: "failure", unmappedstatus: "failed" }),
      TOKEN,
      d,
    );
    expect(r.result).toBe("failed");
    expect(applied[0]!.outcome).toBe("failed");
  });
  it("9. pending response stays pending", async () => {
    const { d } = deps({ verifyPayment: async () => verifyReply("pending", "100.00", "pending") });
    const r = await processPayuReturn(
      body({ status: "pending", unmappedstatus: "pending" }),
      TOKEN,
      d,
    );
    expect(r.result).toBe("pending");
  });
});

describe("Verify Payment API", () => {
  it("10. builds key|verify_payment|txnid|salt hash and never sends salt", () => {
    const cfg = resolvePayuConfig(env).config!;
    const req = buildPayuVerifyRequest(cfg, TXN);
    expect(req).toMatchObject({ key: KEY, command: "verify_payment", var1: TXN });
    expect(req.hash).toBe(buildPayuVerifyHash(KEY, TXN, SALT));
    expect(JSON.stringify(req)).not.toContain(SALT);
    expect(cfg.baseUrl).toBe("https://test.payu.in");
  });
  it("11. disagreement (browser success, PayU pending) is not paid", async () => {
    const { d, applied } = deps({
      verifyPayment: async () => verifyReply("pending", "100.00", "pending"),
    });
    const r = await processPayuReturn(body(), TOKEN, d);
    expect(r.result).toBe("verify_disagreement");
    expect(applied[0]!.outcome).toBe("pending");
  });
  it("11b. PayU record amount differs -> not paid", async () => {
    const { d, applied } = deps({ verifyPayment: async () => verifyReply("success", "1.00") });
    expect((await processPayuReturn(body(), TOKEN, d)).result).toBe("amount_mismatch");
    expect(applied.some((a) => a.outcome === "paid")).toBe(false);
  });
  it("12. verify API failure leaves payment pending", async () => {
    const { d, applied } = deps({
      verifyPayment: async () => {
        throw new Error("network");
      },
    });
    expect((await processPayuReturn(body(), TOKEN, d)).result).toBe("verify_failed");
    expect(applied[0]!.outcome).toBe("pending");
  });
});

describe("idempotency + ownership", () => {
  it("13/15. duplicate success is a no-op on second delivery", async () => {
    const { d } = deps();
    const afterApply = vi.fn(async () => {});
    d.afterApply = afterApply;
    expect((await processPayuReturn(body(), TOKEN, d)).result).toBe("paid");
    expect((await processPayuReturn(body(), TOKEN, d)).result).toBe("duplicate");
    const confirmed = afterApply.mock.calls.filter(
      (c) => (c as unknown as [Record<string, unknown>])[0]["registration_confirmed"] === true,
    );
    expect(confirmed).toHaveLength(1);
  });
  it("14. return token that does not own the payment is rejected", async () => {
    const { d, applied } = deps();
    const r = await processPayuReturn(body(), "b".repeat(32), d);
    expect(r.result).toBe("ownership_mismatch");
    expect(applied.some((a) => a.verified)).toBe(false);
  });
  it("14b. txnid for a stale attempt is rejected", async () => {
    const { d } = deps({
      loadPaymentByTxn: async () =>
        ({ id: PAYMENT_ID, registration_id: "reg-1", amount: "100.00", attempt_count: 2 }) as never,
    });
    expect((await processPayuReturn(body(), TOKEN, d)).result).toBe("ownership_mismatch");
  });
});

describe("secrets + unchanged providers", () => {
  it("16. no salt, key or hash in audit payloads or logs", async () => {
    const logs: string[] = [];
    const { d, applied } = deps({ log: (e, x) => logs.push(e + JSON.stringify(x)) });
    await processPayuReturn(body(), TOKEN, d);
    await processPayuReturn(body({ hash: "0".repeat(128) }), TOKEN, d);
    const text = JSON.stringify(applied) + logs.join("");
    expect(text).not.toContain(SALT);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(body().hash);
    expect(text).not.toContain("asha@example.com");
  });
  it("17/18. Cashfree and QR/UPI registry entries unchanged; PayU still unavailable", () => {
    expect(PAYMENT_PROVIDERS.cashfree.capabilities.supportsRefunds).toBe(true);
    expect(PAYMENT_PROVIDERS.qr_upi.available).toBe(true);
    expect(PAYMENT_PROVIDERS.payu.available).toBe(false);
    const cf = readFileSync("src/services/payment/cashfreeWebhook.server.ts", "utf8");
    expect(cf).toContain('_provider: "cashfree"');
  });
  it("live mode still refused without PAYU_ALLOW_LIVE", async () => {
    const { d } = deps({ env: { ...env, PAYU_MODE: "live" } });
    expect((await processPayuReturn(body(), TOKEN, d)).result).toBe("not_configured");
  });
});
