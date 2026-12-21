import { readFileSync } from "fs";
import { describe, expect, it, vi } from "vitest";

import { buildPayuTxnId, generatePayuResponseHash } from "@/lib/payment/payu";
import {
  processPayuReturn,
  PAYU_EVENT_RETURN,
  PAYU_EVENT_WEBHOOK,
  type ApplyArgs,
  type PayuReturnDeps,
} from "@/services/payment/payuReturn.server";
import { processPayuWebhook } from "@/services/payment/payuWebhook.server";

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

/** Shared mock of the atomic RPC: event-id dedupe + monotonic state machine. */
function deps(over: Partial<PayuReturnDeps> = {}) {
  const applied: ApplyArgs[] = [];
  const seen = new Set<string>();
  const state = { status: "pending_verification", confirmations: 0 };
  const logs: Array<{ event: string; data: Record<string, unknown> }> = [];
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
            status: state.status,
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
      if (state.status === "paid")
        return { result: a.outcome === "paid" ? "already_paid" : "stale_ignored" };
      if (a.outcome === "paid") {
        state.status = "paid";
        return { result: "paid", registration_confirmed: true };
      }
      if (a.outcome === "failed") state.status = "failed";
      return { result: a.outcome };
    }),
    afterApply: vi.fn(async (raw: Record<string, unknown>) => {
      if (raw["registration_confirmed"]) state.confirmations += 1;
    }),
    log: (event, data) => logs.push({ event, data }),
    ...over,
  };
  return { d, applied, state, logs };
}

describe("Phase 9.4 PayU webhook", () => {
  it("1/6. valid success webhook + Verify API agreement marks paid via webhook event type", async () => {
    const { d, applied, state } = deps();
    const r = await processPayuWebhook(body(), d);
    expect(r).toEqual({ status: 200, body: { result: "paid" } });
    expect(d.verifyPayment).toHaveBeenCalledTimes(1);
    expect(applied[0]!.eventType).toBe(PAYU_EVENT_WEBHOOK);
    expect(applied[0]!.payload["source"]).toBe("payu_webhook");
    expect(state.confirmations).toBe(1);
  });
  it("2. invalid hash: 401, no verify, no paid", async () => {
    const { d, applied, state } = deps();
    const r = await processPayuWebhook(body({ hash: "f".repeat(128) }), d);
    expect(r.status).toBe(401);
    expect(d.verifyPayment).not.toHaveBeenCalled();
    expect(applied.every((a) => !a.verified)).toBe(true);
    expect(state.status).not.toBe("paid");
  });
  it("3. wrong merchant key rejected before any lookup", async () => {
    const { d, applied } = deps();
    const r = await processPayuWebhook(body({ key: "otherKEY" }), d);
    expect(r).toEqual({ status: 401, body: { result: "wrong_key" } });
    expect(applied).toHaveLength(0);
  });
  it("4. unknown txnid: nothing created, sanitized log only", async () => {
    const { d, applied, logs } = deps();
    const r = await processPayuWebhook(body({ txnid: "CMdeadbeefA1" }), d);
    expect(r.body.result).toBe("unknown_txn");
    expect(applied).toHaveLength(0);
    const s = JSON.stringify(logs);
    expect(s).not.toContain(SALT);
    expect(s).not.toContain("asha@example.com");
  });
  it("5. wrong amount: not paid", async () => {
    const { d, state } = deps();
    const r = await processPayuWebhook(body({ amount: "1.00" }), d);
    expect(r.body.result).toBe("amount_mismatch");
    expect(state.status).not.toBe("paid");
    expect(d.verifyPayment).not.toHaveBeenCalled();
  });
  it("7. Verify API disagreement (pending) never marks paid", async () => {
    const { d, state } = deps({
      verifyPayment: vi.fn(async () => verifyReply("pending", "100.00", "pending")),
    });
    const r = await processPayuWebhook(body(), d);
    expect(r.body.result).toBe("verify_disagreement");
    expect(state.status).not.toBe("paid");
  });
  it("8. Verify API unavailable: 503 so PayU retries, not paid", async () => {
    const { d, state } = deps({
      verifyPayment: vi.fn(async () => {
        throw new Error("down");
      }),
    });
    const r = await processPayuWebhook(body(), d);
    expect(r).toEqual({ status: 503, body: { result: "verify_failed" } });
    expect(state.status).not.toBe("paid");
  });
  it("9. failed webhook records failure", async () => {
    const { d, state } = deps({
      verifyPayment: vi.fn(async () => verifyReply("failure", "100.00", "failed")),
    });
    const r = await processPayuWebhook(body({ status: "failure", unmappedstatus: "failed" }), d);
    expect(r.body.result).toBe("failed");
    expect(state.status).toBe("failed");
  });
  it("10. user-cancelled webhook is a non-paid outcome", async () => {
    const { d, state } = deps({
      verifyPayment: vi.fn(async () => verifyReply("failure", "100.00", "userCancelled")),
    });
    const r = await processPayuWebhook(
      body({ status: "failure", unmappedstatus: "userCancelled" }),
      d,
    );
    expect(r.status).toBe(200);
    expect(state.status).not.toBe("paid");
  });
  it("11. pending webhook never paid, not failure", async () => {
    const { d, state } = deps({
      verifyPayment: vi.fn(async () => verifyReply("pending", "100.00", "pending")),
    });
    const r = await processPayuWebhook(body({ status: "pending", unmappedstatus: "pending" }), d);
    expect(r.body.result).toBe("pending");
    expect(state.status).toBe("pending_verification");
  });
  it("12. duplicate success webhook: one transition, one confirmation", async () => {
    const { d, state } = deps();
    await processPayuWebhook(body(), d);
    const r2 = await processPayuWebhook(body(), d);
    expect(r2).toEqual({ status: 200, body: { result: "duplicate" } });
    expect(state.confirmations).toBe(1);
  });
  it("13. webhook after browser-return success: no second confirmation", async () => {
    const { d, state, applied } = deps();
    expect((await processPayuReturn(body(), TOKEN, d)).result).toBe("paid");
    expect(applied[0]!.eventType).toBe(PAYU_EVENT_RETURN);
    const r = await processPayuWebhook(body(), d);
    expect(r.status).toBe(200);
    expect(["duplicate", "already_paid"]).toContain(r.body.result);
    expect(state.confirmations).toBe(1);
  });
  it("14. browser-return after webhook success: no second confirmation", async () => {
    const { d, state } = deps();
    await processPayuWebhook(body(), d);
    const r = await processPayuReturn(body(), TOKEN, d);
    expect(["duplicate", "already_paid"]).toContain(r.result);
    expect(state.confirmations).toBe(1);
  });
  it("14b. simultaneous deliveries converge on one confirmation", async () => {
    const { d, state } = deps();
    await Promise.all([
      processPayuWebhook(body(), d),
      processPayuReturn(body(), TOKEN, d),
      processPayuWebhook(body(), d),
    ]);
    expect(state.status).toBe("paid");
    expect(state.confirmations).toBe(1);
  });
  it("15. delayed failure after paid does not move payment backwards", async () => {
    const { d, state } = deps();
    await processPayuWebhook(body(), d);
    d.verifyPayment = vi.fn(async () => verifyReply("failure", "100.00", "failed"));
    const r = await processPayuWebhook(
      body({ status: "failure", unmappedstatus: "failed", mihpayid: "999" }),
      d,
    );
    expect(r.status).toBe(200);
    expect(state.status).toBe("paid");
  });
  it("16. txnid from an older attempt (ownership mismatch) is rejected", async () => {
    const old = buildPayuTxnId(PAYMENT_ID, 2);
    const { d, state } = deps({
      loadPaymentByTxn: async () =>
        ({
          id: PAYMENT_ID,
          registration_id: "reg-1",
          organization_id: "org-1",
          provider: "payu",
          amount: "100.00",
          currency: "INR",
          status: "pending_verification",
          attempt_count: 1,
          provider_order_id: old,
        }) as never,
    });
    const r = await processPayuWebhook(body({ txnid: old }), d);
    expect(r.body.result).toBe("ownership_mismatch");
    expect(state.status).not.toBe("paid");
  });
  it("16b. a registration id in the payload is ignored", async () => {
    const { d, state } = deps();
    await processPayuWebhook({ ...body(), registration_id: "reg-attacker", udf2: "" }, d);
    expect(state.status).toBe("paid");
  });
  it("17. saved events and logs contain no salt, hash, or email", async () => {
    const { d, applied, logs } = deps();
    const b = body();
    await processPayuWebhook(b, d);
    await processPayuWebhook(body({ hash: "0".repeat(128) }), d);
    const s = JSON.stringify({ applied, logs });
    expect(s).not.toContain(SALT);
    expect(s).not.toContain(b.hash);
    expect(s).not.toContain("asha@example.com");
    expect(s).not.toContain("Asha");
  });
  it("invalid-hash retries collapse to one audit event id", async () => {
    const { d, applied } = deps();
    await processPayuWebhook(body({ hash: "f".repeat(128) }), d);
    await processPayuWebhook(body({ hash: "f".repeat(128) }), d);
    expect(new Set(applied.map((a) => a.eventId)).size).toBe(1);
  });
  it("hash honours PayU additionalCharges prefix", async () => {
    const { d, state } = deps();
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
      additionalCharges: "2.00",
    };
    const r = await processPayuWebhook({ ...f, hash: generatePayuResponseHash(f, SALT) }, d);
    expect(r.body.result).toBe("paid");
    expect(state.status).toBe("paid");
  });
  it("not configured / live mode refused", async () => {
    const { d } = deps({ env: {} });
    expect((await processPayuWebhook(body(), d)).status).toBe(503);
  });
  it("18/19. Cashfree webhook route and manual flows untouched by PayU webhook", () => {
    const route = readFileSync("src/routes/api/public/payment/payu-webhook.ts", "utf8");
    expect(route).not.toMatch(/cashfree|manual/i);
    const cf = readFileSync("src/routes/api/public/payment/cashfree-webhook.ts", "utf8");
    expect(cf).not.toMatch(/payu/i);
  });
});
