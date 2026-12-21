// Phase 9.5 — controlled PayU live mode enablement.
import { describe, expect, it } from "vitest";

import { PAYMENT_PROVIDERS, listSelectablePaymentProviders } from "@/lib/payment";
import {
  PAYU_LIVE_BASE_URL,
  PAYU_TEST_BASE_URL,
  payuPaymentEndpoint,
  payuVerifyEndpoint,
  resolvePayuCheckoutGate,
  resolvePayuConfig,
} from "@/lib/payment/payu";
import { resolveProviderSelectionContext } from "@/services/payment/providerSelection.server";
import { assertLiveSafeReturnUrl } from "@/services/payment/payuCheckout.server";

const TEST = { PAYU_TEST_CHECKOUT: "true", PAYU_KEY: "K", PAYU_SALT: "S" };
const LIVE = { PAYU_MODE: "live", PAYU_ALLOW_LIVE: "true", PAYU_KEY: "LK", PAYU_SALT: "LS" };
const ids = (env: Record<string, string>) =>
  listSelectablePaymentProviders(resolveProviderSelectionContext(env)).map((p) => p.id);

describe("Phase 9.5 — test mode", () => {
  it("enabled with test opt-in and credentials, using the test endpoint", () => {
    expect(resolvePayuCheckoutGate(TEST)).toEqual({
      enabled: true,
      mode: "test",
      reason: "enabled",
    });
    const cfg = resolvePayuConfig(TEST).config!;
    expect(payuPaymentEndpoint(cfg)).toBe(`${PAYU_TEST_BASE_URL}/_payment`);
    expect(payuVerifyEndpoint(cfg)).toContain("test.payu.in");
  });
  it("test gate still required in test mode", () => {
    expect(resolvePayuCheckoutGate({ PAYU_KEY: "K", PAYU_SALT: "S" }).enabled).toBe(false);
  });
});

describe("Phase 9.5 — live mode", () => {
  it("enabled only with live + allow + key + salt, using production endpoints", () => {
    expect(resolvePayuCheckoutGate(LIVE)).toEqual({
      enabled: true,
      mode: "live",
      reason: "enabled",
    });
    const cfg = resolvePayuConfig(LIVE).config!;
    expect(payuPaymentEndpoint(cfg)).toBe(`${PAYU_LIVE_BASE_URL}/_payment`);
    expect(payuVerifyEndpoint(cfg)).toBe("https://info.payu.in/merchant/postservice.php?form=2");
    expect(ids(LIVE)).toContain("payu");
  });
});

describe("Phase 9.5 — safety", () => {
  it("live without PAYU_ALLOW_LIVE=true is unavailable", () => {
    for (const v of [undefined, "false", "TRUE ", "1"]) {
      const env = { ...LIVE, PAYU_ALLOW_LIVE: v } as Record<string, string>;
      expect(resolvePayuCheckoutGate(env).enabled).toBe(false);
      expect(ids(env)).not.toContain("payu");
    }
  });
  it("live with missing key or salt is unavailable", () => {
    expect(resolvePayuCheckoutGate({ ...LIVE, PAYU_KEY: "" }).reason).toBe("missing_credentials");
    expect(resolvePayuCheckoutGate({ ...LIVE, PAYU_SALT: "" }).reason).toBe("missing_credentials");
  });
  it("PAYU_TEST_CHECKOUT=true cannot override the live gate or fall back to test", () => {
    const g = resolvePayuCheckoutGate({
      ...LIVE,
      PAYU_ALLOW_LIVE: "false",
      PAYU_TEST_CHECKOUT: "true",
    });
    expect(g).toEqual({ enabled: false, mode: "live", reason: "live_not_allowed" });
  });
  it("selection context exposes booleans only", () => {
    const ctx = resolveProviderSelectionContext(LIVE);
    expect(Object.values(ctx).every((v) => typeof v === "boolean")).toBe(true);
    expect(JSON.stringify(ctx)).not.toMatch(/LK|LS/);
  });
  it("live return URL must be public HTTPS", () => {
    const ok = "https://chessmanager.in/api/public/payment/payu-return?t=x";
    expect(assertLiveSafeReturnUrl("live", ok)).toBe(ok);
    expect(() => assertLiveSafeReturnUrl("live", "http://chessmanager.in/x")).toThrow();
    expect(() => assertLiveSafeReturnUrl("live", "https://localhost:8080/x")).toThrow();
    expect(assertLiveSafeReturnUrl("test", "http://localhost:8080/x")).toContain("localhost");
  });
  it("registry keeps PayU and Cashfree unavailable; qr_upi unchanged", () => {
    expect(PAYMENT_PROVIDERS.payu.available).toBe(false);
    expect(PAYMENT_PROVIDERS.cashfree.available).toBe(false);
    expect(ids({})).toEqual(["qr_upi"]);
  });
});
