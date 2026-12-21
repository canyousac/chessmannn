// Phase 6.2 — Cashfree endpoint safety hardening.
//
// `CASHFREE_API_BASE_URL` is a PIN, not an override: the only accepted value is
// the official endpoint for the already-resolved environment. Everything else
// fails closed through the existing `config: null` contract, before any
// credential-bearing request can be addressed anywhere.
//
// No network, no Supabase, no real credential: the fetch implementation is a
// spy that must never be called.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CASHFREE_PRODUCTION_BASE_URL,
  CASHFREE_SANDBOX_BASE_URL,
  createCashfreeGatewayDriver,
  resolveCashfreeCheckoutGate,
  resolveCashfreeConfig,
  CashfreeError,
} from "@/lib/payment/cashfree";
import { resolvePaymentRequirement } from "@/lib/payment";
import {
  CashfreeCheckoutUnavailable,
  startCashfreeCheckout,
  syncCashfreeCheckout,
} from "@/services/payment/cashfreeCheckout.server";
import { processCashfreeWebhook } from "@/services/payment/cashfreeWebhook.server";

const SANDBOX_ENV = {
  CASHFREE_ENV: "sandbox",
  CASHFREE_APP_ID: "TEST_APP_ID_0001",
  CASHFREE_SECRET_KEY: "cfsk_ma_test_0123456789abcdef_fake",
  CASHFREE_WEBHOOK_SECRET: "whsec_cashfree_sandbox_test_secret",
  CASHFREE_SANDBOX_CHECKOUT: "true",
};

const PRODUCTION_ENV = {
  ...SANDBOX_ENV,
  CASHFREE_ENV: "production",
  CASHFREE_ALLOW_PRODUCTION: "true",
};

const ORIGINAL_ENV = { ...process.env };

/** A Supabase double that fails the test if it is ever touched. */
function forbiddenSupabase() {
  return {
    rpc: vi.fn(() => {
      throw new Error("the database must not be reached with an invalid endpoint");
    }),
  } as never;
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------

describe("Phase 6.2 — endpoint resolution", () => {
  it("1. sandbox with no override resolves the official sandbox endpoint", () => {
    const { config, reason } = resolveCashfreeConfig(SANDBOX_ENV);
    expect(reason).toBeNull();
    expect(config).toMatchObject({
      environment: "sandbox",
      baseUrl: CASHFREE_SANDBOX_BASE_URL,
    });
  });

  it("2. sandbox with the official sandbox endpoint and a trailing slash is accepted, normalized", () => {
    const { config } = resolveCashfreeConfig({
      ...SANDBOX_ENV,
      CASHFREE_API_BASE_URL: `  ${CASHFREE_SANDBOX_BASE_URL}//  `,
    });
    expect(config?.baseUrl).toBe(CASHFREE_SANDBOX_BASE_URL);
  });

  it("3. sandbox pointed at the production endpoint is rejected", () => {
    const result = resolveCashfreeConfig({
      ...SANDBOX_ENV,
      CASHFREE_API_BASE_URL: CASHFREE_PRODUCTION_BASE_URL,
    });
    expect(result.config).toBeNull();
    expect(result.reason).toContain("CASHFREE_API_BASE_URL");
  });

  it.each([
    ["4. arbitrary host", "https://evil.example.com/pg"],
    ["5. http:// endpoint", "http://sandbox.cashfree.com/pg"],
    ["6. malformed endpoint", "not a url at all"],
    ["look-alike host", "https://sandbox.cashfree.com.evil.test/pg"],
    ["path traversal on the official host", "https://sandbox.cashfree.com/pg/../../x"],
  ])("%s is rejected", (_label, value) => {
    const result = resolveCashfreeConfig({ ...SANDBOX_ENV, CASHFREE_API_BASE_URL: value });
    expect(result.config).toBeNull();
    expect(result.reason).toBeTruthy();
  });

  it("7. production with the production endpoint resolves when production is explicitly allowed", () => {
    const { config } = resolveCashfreeConfig({
      ...PRODUCTION_ENV,
      CASHFREE_API_BASE_URL: CASHFREE_PRODUCTION_BASE_URL,
    });
    expect(config).toMatchObject({
      environment: "production",
      baseUrl: CASHFREE_PRODUCTION_BASE_URL,
    });
  });

  it("8. production pointed at the sandbox endpoint is rejected", () => {
    const result = resolveCashfreeConfig({
      ...PRODUCTION_ENV,
      CASHFREE_API_BASE_URL: CASHFREE_SANDBOX_BASE_URL,
    });
    expect(result.config).toBeNull();
    expect(result.reason).toContain("production");
  });

  it("CASHFREE_ALLOW_PRODUCTION is still checked before the endpoint", () => {
    const result = resolveCashfreeConfig({
      ...SANDBOX_ENV,
      CASHFREE_ENV: "production",
      CASHFREE_API_BASE_URL: CASHFREE_PRODUCTION_BASE_URL,
    });
    expect(result.config).toBeNull();
    expect(result.reason).toContain("CASHFREE_ALLOW_PRODUCTION");
  });

  it("api version and timeout behaviour are unchanged", () => {
    const { config } = resolveCashfreeConfig({
      ...SANDBOX_ENV,
      CASHFREE_API_VERSION: "2099-01-01",
      CASHFREE_TIMEOUT_MS: "2500",
    });
    expect(config).toMatchObject({ apiVersion: "2099-01-01", timeoutMs: 2500 });
  });
});

describe("Phase 6.2 — no credential ever leaves the process", () => {
  it("9. an invalid endpoint fails before any fetch", async () => {
    const fetchImpl = vi.fn();
    const driver = createCashfreeGatewayDriver({
      env: { ...SANDBOX_ENV, CASHFREE_API_BASE_URL: "https://evil.example.com/pg" },
      fetchImpl: fetchImpl as never,
    });

    await expect(driver.getPaymentStatus("cmpay_order_1")).rejects.toBeInstanceOf(CashfreeError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("the checkout gate closes on an invalid endpoint", () => {
    const gate = resolveCashfreeCheckoutGate({
      ...SANDBOX_ENV,
      CASHFREE_API_BASE_URL: CASHFREE_PRODUCTION_BASE_URL,
    });
    expect(gate).toMatchObject({ enabled: false, reason: "missing_credentials" });
  });

  it("10. startCashfreeCheckout fails closed", async () => {
    Object.assign(process.env, SANDBOX_ENV, {
      CASHFREE_API_BASE_URL: CASHFREE_PRODUCTION_BASE_URL,
    });
    const supabase = forbiddenSupabase();
    await expect(startCashfreeCheckout(supabase, "reg_token_phase62")).rejects.toBeInstanceOf(
      CashfreeCheckoutUnavailable,
    );
  });

  it("11. syncCashfreeCheckout fails closed", async () => {
    Object.assign(process.env, SANDBOX_ENV, {
      CASHFREE_API_BASE_URL: "https://evil.example.com/pg",
    });
    const supabase = forbiddenSupabase();
    await expect(syncCashfreeCheckout(supabase, "reg_token_phase62")).rejects.toBeInstanceOf(
      CashfreeCheckoutUnavailable,
    );
  });

  it("12. the webhook path never calls a non-canonical endpoint", async () => {
    Object.assign(process.env, SANDBOX_ENV, {
      CASHFREE_API_BASE_URL: "https://evil.example.com/pg",
    });
    const fetchImpl = vi.fn();
    const driver = createCashfreeGatewayDriver({ fetchImpl: fetchImpl as never });
    const supabase = forbiddenSupabase();

    const response = await processCashfreeWebhook({
      rawBody: JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK" }),
      headers: { "x-webhook-signature": "not-a-real-signature", "x-webhook-timestamp": "1" },
      supabase,
      driver,
    });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("Phase 6.2 — nothing else changed", () => {
  it("13. the sandbox gate still enables checkout with a clean configuration", () => {
    expect(resolveCashfreeCheckoutGate(SANDBOX_ENV)).toMatchObject({
      enabled: true,
      environment: "sandbox",
      reason: "enabled",
    });
  });

  it("14. qr_upi is unaffected by any endpoint configuration", () => {
    Object.assign(process.env, { CASHFREE_API_BASE_URL: "https://evil.example.com/pg" });
    const requirement = resolvePaymentRequirement({
      settings: { entryFee: 500, currency: "INR", provider: "qr_upi" },
      method: {
        id: "m1",
        organizationName: "Org",
        provider: "qr_upi",
        method: "upi_qr",
        qrImagePath: "org/qr.png",
        upiId: "org@upi",
        accountHolderName: "Org",
        instructions: null,
        active: true,
      },
    } as never);
    expect(requirement).toMatchObject({ required: true, ready: true, requiresProofUpload: true });
  });
});
