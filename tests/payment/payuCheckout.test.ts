import { readFileSync } from "fs";
import { describe, expect, it, vi } from "vitest";

import {
  PAYU_TEST_BASE_URL,
  buildPayuCheckoutPayload,
  buildPayuTxnId,
  generatePayuRequestHash,
  resolvePayuCheckoutGate,
  resolvePayuConfig,
} from "@/lib/payment/payu";
import { PAYMENT_PROVIDERS } from "@/lib/payment/providers";
import {
  PayuCheckoutError,
  startPayuCheckout,
  toPayuCheckoutFailure,
  type PayuCheckoutDeps,
} from "@/services/payment/payuCheckout.server";
import type { RegistrationPaymentGatewayRow } from "@/services/payment/payment.types";

const PAYMENT_ID = "0f8e1d2c-3b4a-5968-7a6b-5c4d3e2f1a0b";
const TOKEN = "abcdef0123456789abcdef";
const SALT = "SECRET_SALT_VALUE";
const KEY = "merchantKey";
const ENV = { PAYU_TEST_CHECKOUT: "true", PAYU_KEY: KEY, PAYU_SALT: SALT };

function payment(over: Partial<RegistrationPaymentGatewayRow> = {}): RegistrationPaymentGatewayRow {
  return {
    id: PAYMENT_ID,
    registration_id: "reg-1",
    organization_id: "org-1",
    tournament_id: "t-1",
    provider: "payu",
    status: "submitted",
    amount: "500",
    currency: "INR",
    provider_order_id: null,
    attempt_count: 1,
    ...over,
  } as unknown as RegistrationPaymentGatewayRow;
}

function deps(over: Partial<PayuCheckoutDeps> = {}) {
  let row = payment();
  const d: PayuCheckoutDeps = {
    env: ENV,
    baseUrl: "https://chess.example",
    prepareIntent: vi.fn(async () => ({
      action: "created" as const,
      payment_id: PAYMENT_ID,
      payment_status: "submitted" as const,
      provider_order_id: null,
      amount: "500",
      currency: "INR",
      attempt: 1,
      tournament_name: "City Open",
    })),
    loadPayment: vi.fn(async () => row),
    loadIdentity: vi.fn(async () => ({
      full_name: "Asha Rao",
      email: "asha@example.com",
      phone: "+91 98765 43210",
      public_token: TOKEN,
    })),
    assertAmount: vi.fn(async (p) => Number(p.amount)),
    claimTxn: vi.fn(async (_id, txnid) => {
      if (row.provider_order_id) return false;
      row = payment({ provider_order_id: txnid });
      return true;
    }),
    recordEvent: vi.fn(async () => {}),
    ...over,
  };
  return d;
}

describe("PayU transaction id", () => {
  it("is deterministic, alphanumeric and within 25 chars", () => {
    const a = buildPayuTxnId(PAYMENT_ID, 1);
    expect(a).toBe("CM0f8e1d2c3b4a59687a6bA1");
    expect(a).toBe(buildPayuTxnId(PAYMENT_ID, 1));
    expect(a.length).toBeLessThanOrEqual(25);
    expect(a).toMatch(/^[A-Za-z0-9]+$/);
    expect(buildPayuTxnId(PAYMENT_ID, 2)).not.toBe(a);
  });
  it("rejects bad input", () => {
    expect(() => buildPayuTxnId("nope", 1)).toThrow();
    expect(() => buildPayuTxnId(PAYMENT_ID, 0)).toThrow();
  });
});

describe("PayU checkout gate", () => {
  it("is off unless explicitly opted in", () => {
    expect(resolvePayuCheckoutGate({ PAYU_KEY: KEY, PAYU_SALT: SALT }).reason).toBe("not_opted_in");
  });
  it("reports missing credentials", () => {
    expect(resolvePayuCheckoutGate({ PAYU_TEST_CHECKOUT: "true" }).reason).toBe(
      "missing_credentials",
    );
  });
  it("Phase 9.5: live only with explicit PAYU_ALLOW_LIVE=true", () => {
    expect(resolvePayuCheckoutGate({ ...ENV, PAYU_MODE: "live" }).reason).toBe("live_not_allowed");
    expect(resolvePayuCheckoutGate({ ...ENV, PAYU_MODE: "live", PAYU_ALLOW_LIVE: "true" })).toEqual(
      {
        enabled: true,
        mode: "live",
        reason: "enabled",
      },
    );
  });
  it("enables test mode only", () => {
    expect(resolvePayuCheckoutGate(ENV)).toEqual({
      enabled: true,
      mode: "test",
      reason: "enabled",
    });
  });
});

describe("PayU hosted checkout payload", () => {
  it("has the required fields, test endpoint and a valid hash", () => {
    const config = resolvePayuConfig(ENV).config!;
    const p = buildPayuCheckoutPayload(config, {
      txnid: "CM1A1",
      amount: 500,
      currency: "INR",
      productinfo: "City | Open",
      firstname: "Asha",
      email: "asha@example.com",
      phone: "+91 98765 43210",
      returnUrl: "https://x/r",
    });
    expect(p.actionUrl).toBe(`${PAYU_TEST_BASE_URL}/_payment`);
    for (const f of [
      "key",
      "txnid",
      "amount",
      "productinfo",
      "firstname",
      "email",
      "surl",
      "furl",
      "hash",
    ]) {
      expect(p.fields[f]).toBeTruthy();
    }
    expect(p.fields["amount"]).toBe("500.00");
    expect(p.fields["productinfo"]).not.toContain("|");
    expect(p.fields["phone"]).toBe("9876543210");
    expect(p.fields["hash"]).toBe(
      generatePayuRequestHash(
        {
          key: KEY,
          txnid: "CM1A1",
          amount: "500.00",
          productinfo: p.fields["productinfo"]!,
          firstname: "Asha",
          email: "asha@example.com",
        },
        SALT,
      ),
    );
    expect(JSON.stringify(p)).not.toContain(SALT);
  });
});

describe("startPayuCheckout", () => {
  it("initiates with the server-authoritative amount and persists the txnid", async () => {
    const d = deps();
    const out = await startPayuCheckout(TOKEN, d);
    expect(d.prepareIntent).toHaveBeenCalledWith(TOKEN);
    expect(out.amount).toBe(500);
    expect(out.txnid).toBe(buildPayuTxnId(PAYMENT_ID, 1));
    expect(d.claimTxn).toHaveBeenCalledWith(PAYMENT_ID, out.txnid);
    expect(out.checkout?.fields["amount"]).toBe("500.00");
    expect(out.checkout?.fields["surl"]).toBe(
      `https://chess.example/api/public/payment/payu-return?t=${TOKEN}`,
    );
    expect(out.paymentStatus).toBe("submitted");
    expect(out.alreadyPaid).toBe(false);
  });

  it("forwards an applied coupon code for server-side payment pricing", async () => {
    const d = deps({
      prepareIntent: vi.fn(async () => ({
        action: "created" as const,
        payment_id: PAYMENT_ID,
        payment_status: "submitted" as const,
        provider_order_id: null,
        amount: "250.00",
        currency: "INR",
        attempt: 1,
        tournament_name: "City Open",
      })),
      loadPayment: vi.fn(async () => payment({ amount: "250.00" })),
      assertAmount: vi.fn(async () => 250),
    });

    const out = await startPayuCheckout(TOKEN, d, 0, "SAVE50");
    expect(d.prepareIntent).toHaveBeenCalledWith(TOKEN, "SAVE50");
    expect(out.amount).toBe(250);
    expect(out.checkout?.fields["amount"]).toBe("250.00");
  });

  it("never returns or logs the salt", async () => {
    const d = deps();
    const out = await startPayuCheckout(TOKEN, d);
    expect(JSON.stringify(out)).not.toContain(SALT);
    expect(JSON.stringify((d.recordEvent as ReturnType<typeof vi.fn>).mock.calls)).not.toContain(
      SALT,
    );
    expect(JSON.stringify((d.recordEvent as ReturnType<typeof vi.fn>).mock.calls)).not.toContain(
      out.checkout!.fields["hash"]!,
    );
  });

  it("reuses the same transaction on a duplicate click", async () => {
    const d = deps();
    const first = await startPayuCheckout(TOKEN, d);
    const second = await startPayuCheckout(TOKEN, d);
    expect(second.txnid).toBe(first.txnid);
    expect(second.reused).toBe(true);
    expect(second.checkout?.fields["hash"]).toBe(first.checkout?.fields["hash"]);
  });

  it("rejects an amount that does not match the settings", async () => {
    const d = deps({ assertAmount: vi.fn(async () => Promise.reject(new Error("mismatch"))) });
    await expect(startPayuCheckout(TOKEN, d)).rejects.toMatchObject({ reason: "invalid_amount" });
    expect(d.claimTxn).not.toHaveBeenCalled();
  });

  it("rejects an invalid payment state", async () => {
    const d = deps({ loadPayment: vi.fn(async () => payment({ status: "rejected" })) });
    await expect(startPayuCheckout(TOKEN, d)).rejects.toMatchObject({ reason: "invalid_state" });
  });

  it("rejects a non-PayU payment", async () => {
    const d = deps({ loadPayment: vi.fn(async () => payment({ provider: "cashfree" })) });
    await expect(startPayuCheckout(TOKEN, d)).rejects.toMatchObject({ reason: "invalid_order" });
  });

  it("refuses when credentials are missing", async () => {
    const d = deps({ env: { PAYU_TEST_CHECKOUT: "true" } });
    await expect(startPayuCheckout(TOKEN, d)).rejects.toMatchObject({
      reason: "missing_credentials",
    });
    expect(d.prepareIntent).not.toHaveBeenCalled();
  });

  it("does not build a checkout for an already-paid registration", async () => {
    const d = deps({
      prepareIntent: vi.fn(async () => ({
        action: "already_paid" as const,
        payment_id: PAYMENT_ID,
        payment_status: "approved" as const,
        provider_order_id: "CMx",
        amount: "500",
        currency: "INR",
        attempt: 1,
      })),
    });
    const out = await startPayuCheckout(TOKEN, d);
    expect(out.alreadyPaid).toBe(true);
    expect(out.checkout).toBeNull();
  });

  it("maps failures to safe messages", () => {
    const f = toPayuCheckoutFailure(new PayuCheckoutError("missing_credentials"));
    expect(f.message).not.toMatch(/PAYU|salt|key/i);
    expect(toPayuCheckoutFailure(new Error("PAYMENT_REGISTRATION_CLOSED boom")).reason).toBe(
      "PAYMENT_REGISTRATION_CLOSED",
    );
    expect(toPayuCheckoutFailure(new Error("db stack trace")).message).not.toContain("stack");
  });
});

describe("safety", () => {
  it("never marks a payment paid during initiation", () => {
    const src = readFileSync("src/services/payment/payuCheckout.server.ts", "utf8");
    expect(src).not.toMatch(/status:\s*"approved"|paid_at|gateway_apply_payment_webhook/);
    // Phase 9.3: the return route now reads the body, but only hands it to the
    // verification pipeline; it never writes payment state itself.
    const ret = readFileSync("src/routes/api/public/payment/payu-return.ts", "utf8");
    expect(ret).toContain("processPayuReturn");
    expect(ret).not.toMatch(/gateway_apply_payment_webhook|\.from\(/);
  });
  it("browser code never imports PayU server modules or reads the salt", () => {
    const panel = readFileSync("src/components/payment/PayuCheckoutPanel.tsx", "utf8");
    expect(panel).not.toMatch(/payuCheckout\.server|PAYU_SALT|lib\/payment\/payu/);
  });
  it("keeps PayU unavailable; Cashfree/QR unchanged", () => {
    expect(PAYMENT_PROVIDERS.payu.available).toBe(false);
    expect(PAYMENT_PROVIDERS.payu.capabilities.supportsRefunds).toBe(true);
    expect(PAYMENT_PROVIDERS.cashfree.capabilities.supportsRefunds).toBe(true);
    expect(PAYMENT_PROVIDERS.qr_upi.available).toBe(true);
  });
});
