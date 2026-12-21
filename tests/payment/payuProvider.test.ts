import { createHash } from "crypto";
import { describe, expect, it } from "vitest";
import {
  PAYMENT_PROVIDERS,
  getPaymentProvider,
  isPaymentProviderId,
  listAvailablePaymentProviders,
} from "@/lib/payment/providers";
import {
  PAYU_LIVE_BASE_URL,
  PAYU_TEST_BASE_URL,
  buildPayuRequestHashString,
  buildPayuResponseHashString,
  describePayuConfig,
  generatePayuRequestHash,
  generatePayuResponseHash,
  resolvePayuConfig,
  resolvePayuMode,
  verifyPayuResponseHash,
} from "@/lib/payment/payu";

const fields = {
  key: "testKey",
  txnid: "TXN123",
  amount: "500.00",
  productinfo: "Entry fee",
  firstname: "Asha",
  email: "asha@example.com",
  udf1: "reg-1",
};

describe("PayU provider registry", () => {
  it("is registered but not yet available", () => {
    expect(isPaymentProviderId("payu")).toBe(true);
    const p = getPaymentProvider("payu");
    expect(p.method).toBe("gateway");
    expect(p.available).toBe(false);
    expect(listAvailablePaymentProviders().map((x) => x.id)).not.toContain("payu");
  });
  it("declares capabilities explicitly; refunds supported (Phase 11)", () => {
    const c = getPaymentProvider("payu").capabilities;
    expect(c).toMatchObject({
      supportsPayments: true,
      supportsWebhooks: true,
      supportsHostedCheckout: true,
      supportsRefunds: true,
    });
  });
  it("leaves cashfree and qr_upi unchanged", () => {
    expect(PAYMENT_PROVIDERS.cashfree.available).toBe(false);
    expect(PAYMENT_PROVIDERS.cashfree.capabilities.supportsRefunds).toBe(true);
    expect(PAYMENT_PROVIDERS.qr_upi.available).toBe(true);
    expect(PAYMENT_PROVIDERS.qr_upi.capabilities.requiresProofUpload).toBe(true);
    expect(PAYMENT_PROVIDERS.qr_upi.capabilities.supportsRefunds).toBe(false);
  });
});

describe("PayU configuration", () => {
  it("defaults to test mode", () => {
    expect(resolvePayuMode({})).toBe("test");
    expect(resolvePayuMode({ PAYU_MODE: "LIVEE" })).toBe("test");
  });
  it("reports missing credentials", () => {
    const r = resolvePayuConfig({});
    expect(r.config).toBeNull();
    expect(r.missing).toEqual(["PAYU_KEY", "PAYU_SALT"]);
  });
  it("loads test config with test endpoint", () => {
    const r = resolvePayuConfig({ PAYU_KEY: "k", PAYU_SALT: "s" });
    expect(r.config?.mode).toBe("test");
    expect(r.config?.baseUrl).toBe(PAYU_TEST_BASE_URL);
  });
  it("refuses live without explicit acknowledgement", () => {
    const r = resolvePayuConfig({ PAYU_MODE: "live", PAYU_KEY: "k", PAYU_SALT: "s" });
    expect(r.config).toBeNull();
    expect(r.reason).toMatch(/PAYU_ALLOW_LIVE/);
  });
  it("uses live endpoint only when explicitly allowed", () => {
    const r = resolvePayuConfig({
      PAYU_MODE: "live",
      PAYU_ALLOW_LIVE: "true",
      PAYU_KEY: "k",
      PAYU_SALT: "s",
    });
    expect(r.config?.baseUrl).toBe(PAYU_LIVE_BASE_URL);
  });
  it("safe description never exposes secrets", () => {
    const r = resolvePayuConfig({ PAYU_KEY: "secretkey", PAYU_SALT: "supersalt" });
    const text = JSON.stringify(describePayuConfig(r));
    expect(text).not.toContain("supersalt");
    expect(text).not.toContain("secretkey");
  });
});

describe("PayU hashing", () => {
  it("builds the official request hash string", () => {
    expect(buildPayuRequestHashString(fields, "SALT")).toBe(
      "testKey|TXN123|500.00|Entry fee|Asha|asha@example.com|reg-1||||||||||SALT",
    );
  });
  it("produces SHA-512 hex of the request string", () => {
    const expected = createHash("sha512")
      .update("testKey|TXN123|500.00|Entry fee|Asha|asha@example.com|reg-1||||||||||SALT")
      .digest("hex");
    const h = generatePayuRequestHash(fields, "SALT");
    expect(h).toBe(expected);
    expect(h).toMatch(/^[0-9a-f]{128}$/);
  });
  it("builds the reverse response hash string and verifies it", () => {
    const resp = { ...fields, status: "success" };
    expect(buildPayuResponseHashString(resp, "SALT")).toBe(
      "SALT|success||||||||||reg-1|asha@example.com|Asha|Entry fee|500.00|TXN123|testKey",
    );
    const h = generatePayuResponseHash(resp, "SALT");
    expect(verifyPayuResponseHash(resp, "SALT", h)).toBe(true);
    expect(verifyPayuResponseHash(resp, "SALT", h.toUpperCase())).toBe(true);
    expect(verifyPayuResponseHash({ ...resp, amount: "1.00" }, "SALT", h)).toBe(false);
    expect(verifyPayuResponseHash(resp, "SALT", "bad")).toBe(false);
  });
});

describe("secret isolation", () => {
  it("no client component imports the PayU module", async () => {
    const { execSync } = await import("child_process");
    const out = execSync('grep -rl "lib/payment/payu" src/components src/routes || true')
      .toString()
      .trim();
    expect(out).toBe("");
  });
});
