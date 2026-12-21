// Phase 10 — PayU production hardening regressions.
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it, vi } from "vitest";

import {
  buildPayuTxnId,
  generatePayuResponseHash,
  payuVerifyEndpoint,
  resolvePayuConfig,
} from "@/lib/payment/payu";
import {
  normalizePayuDbResult,
  processPayuReturn,
  type PayuReturnDeps,
} from "@/services/payment/payuReturn.server";
import { payuWebhookHttpStatus, processPayuWebhook } from "@/services/payment/payuWebhook.server";

const KEY = "merchKEY";
const SALT = "superSALTvalue";
const PAYMENT_ID = "0123456789abcdef0123456789abcdef";
const TXN = buildPayuTxnId(PAYMENT_ID, 2);
const env = { PAYU_KEY: KEY, PAYU_SALT: SALT };

function body(over: Record<string, string> = {}) {
  const f = {
    key: KEY,
    txnid: TXN,
    amount: "100.00",
    productinfo: "Open",
    firstname: "Asha",
    email: "asha@example.com",
    status: "success",
    unmappedstatus: "captured",
    mihpayid: "1",
    ...over,
  };
  return { ...f, hash: generatePayuResponseHash(f, SALT) };
}

function deps(rpc: Record<string, unknown>, attempt = 2): PayuReturnDeps {
  return {
    env,
    loadPaymentByTxn: async () =>
      ({ id: PAYMENT_ID, registration_id: "r", amount: "100.00", attempt_count: attempt }) as never,
    loadPublicToken: async () => "a".repeat(32),
    verifyPayment: async () => ({
      transaction_details: {
        [TXN]: { txnid: TXN, status: "success", amt: "100.00", unmappedstatus: "captured" },
      },
    }),
    apply: vi.fn(async () => rpc),
  };
}

describe("Phase 10 PayU production hardening", () => {
  it("unexpected RPC results never yield an undefined webhook status", async () => {
    for (const raw of [
      "unknown_order",
      "currency_mismatch",
      "verification_failed",
      "weird",
      undefined,
    ]) {
      const r = await processPayuWebhook(body(), deps({ result: raw }));
      expect(typeof r.status).toBe("number");
      expect(r.body.result).not.toBe("paid");
    }
    expect(normalizePayuDbResult("unknown_order")).toBe("unknown_txn");
    expect(normalizePayuDbResult("currency_mismatch")).toBe("amount_mismatch");
    expect(normalizePayuDbResult("unknown_outcome")).toBe("error");
    expect(payuWebhookHttpStatus("error")).toBe(503);
  });

  it("an older attempt's txnid cannot update the newer attempt", async () => {
    const d = deps({ result: "paid" }, 3);
    const r = await processPayuReturn(body(), null, d, "webhook");
    expect(r.result).toBe("ownership_mismatch");
    expect(vi.mocked(d.apply).mock.calls.every((c) => !c[0].verified)).toBe(true);
  });

  it("live mode uses production PayU endpoints", () => {
    const { config } = resolvePayuConfig({ ...env, PAYU_MODE: "live", PAYU_ALLOW_LIVE: "true" });
    expect(config?.baseUrl).toBe("https://secure.payu.in");
    expect(payuVerifyEndpoint(config!)).toContain("info.payu.in");
  });

  it("GET on the return endpoint never processes payment state", () => {
    const src = readFileSync("src/routes/api/public/payment/payu-return.ts", "utf8");
    expect(src).toMatch(/GET: async \(\{ request \}\) => redirectTo\(tokenFrom\(request\)\)/);
  });

  it("PayU secrets are never referenced from client-reachable code or VITE_ vars", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(n)) files.push(p);
      }
    };
    walk("src");
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      expect(s).not.toMatch(/VITE_PAYU/);
      if (/PAYU_SALT/.test(s)) expect(f).toMatch(/payu[\\/]config\.ts$|\.server\.ts$/);
    }
  });
});
