// Phase 5 unblocking — tournament payment-settings selection gate.
//
// Proves that Cashfree becomes selectable ONLY through the existing sandbox
// checkout gate, that the registry is untouched, and that qr_upi is unaffected.

import { describe, expect, it } from "vitest";

import {
  PAYMENT_PROVIDERS,
  PaymentConfigError,
  isPaymentProviderAvailable,
  isPaymentProviderSelectable,
  listAvailablePaymentProviders,
  listSelectablePaymentProviders,
  validateTournamentPaymentSettings,
} from "@/lib/payment";
import { resolveCashfreeCheckoutGate } from "@/lib/payment/cashfree/enablement";

const SANDBOX_ENV = {
  CASHFREE_ENV: "sandbox",
  CASHFREE_SANDBOX_CHECKOUT: "true",
  CASHFREE_APP_ID: "TEST_APP_ID",
  CASHFREE_SECRET_KEY: "TEST_SECRET_KEY",
} as Record<string, string>;

const PRODUCTION_ENV = {
  ...SANDBOX_ENV,
  CASHFREE_ENV: "production",
};

function gate(env: Record<string, string>) {
  return { cashfreeSandboxCheckout: resolveCashfreeCheckoutGate(env).enabled };
}

describe("Phase 5 — Cashfree sandbox selection gate", () => {
  it("registry availability is unchanged: cashfree.available stays false", () => {
    expect(PAYMENT_PROVIDERS.cashfree.available).toBe(false);
    expect(isPaymentProviderAvailable("cashfree")).toBe(false);
    expect(listAvailablePaymentProviders().map((p) => p.id)).toEqual(["qr_upi"]);
  });

  it("sandbox gate enabled → cashfree can be configured for a tournament", () => {
    const selection = gate(SANDBOX_ENV);
    expect(selection.cashfreeSandboxCheckout).toBe(true);
    expect(isPaymentProviderSelectable("cashfree", selection)).toBe(true);

    const settings = validateTournamentPaymentSettings(
      { provider: "cashfree", entryFee: 250 },
      selection,
    );
    expect(settings.provider).toBe("cashfree");
    expect(settings.entryFee).toBe(250);
  });

  it("sandbox gate enabled → cashfree appears in the organizer options, after qr_upi", () => {
    expect(listSelectablePaymentProviders(gate(SANDBOX_ENV)).map((p) => p.id)).toEqual([
      "qr_upi",
      "cashfree",
    ]);
  });

  it("sandbox gate disabled (no opt-in) → cashfree is rejected and hidden", () => {
    const selection = gate({ ...SANDBOX_ENV, CASHFREE_SANDBOX_CHECKOUT: "false" });
    expect(selection.cashfreeSandboxCheckout).toBe(false);
    expect(isPaymentProviderSelectable("cashfree", selection)).toBe(false);
    expect(listSelectablePaymentProviders(selection).map((p) => p.id)).toEqual(["qr_upi"]);
    expect(() =>
      validateTournamentPaymentSettings({ provider: "cashfree", entryFee: 250 }, selection),
    ).toThrow(PaymentConfigError);
  });

  it("no selection context at all → previous behaviour preserved (rejected)", () => {
    expect(isPaymentProviderSelectable("cashfree")).toBe(false);
    expect(listSelectablePaymentProviders().map((p) => p.id)).toEqual(["qr_upi"]);
    expect(() =>
      validateTournamentPaymentSettings({ provider: "cashfree", entryFee: 100 }),
    ).toThrow(PaymentConfigError);
  });

  it("production → cashfree is rejected even with the opt-in flag set", () => {
    const resolved = resolveCashfreeCheckoutGate(PRODUCTION_ENV);
    expect(resolved.enabled).toBe(false);
    const selection = { cashfreeSandboxCheckout: resolved.enabled };
    expect(isPaymentProviderSelectable("cashfree", selection)).toBe(false);
    expect(() =>
      validateTournamentPaymentSettings({ provider: "cashfree", entryFee: 250 }, selection),
    ).toThrow(PaymentConfigError);
  });

  it("other reserved providers stay rejected under an open cashfree gate", () => {
    const selection = gate(SANDBOX_ENV);
    for (const id of ["bank_transfer", "upi_intent", "phonepe"] as const) {
      expect(isPaymentProviderSelectable(id, selection)).toBe(false);
      expect(() =>
        validateTournamentPaymentSettings({ provider: id, entryFee: 100 }, selection),
      ).toThrow(PaymentConfigError);
    }
  });

  it("qr_upi behaviour is unchanged with the gate open or closed", () => {
    for (const selection of [{}, gate(SANDBOX_ENV), gate(PRODUCTION_ENV)]) {
      expect(isPaymentProviderSelectable("qr_upi", selection)).toBe(true);
      const settings = validateTournamentPaymentSettings(
        { provider: "qr_upi", entryFee: 100, customInstructions: "Scan and upload" },
        selection,
      );
      expect(settings).toEqual({
        provider: "qr_upi",
        entryFee: 100,
        currency: "INR",
        customInstructions: "Scan and upload",
        allowFreeRegistration: false,
      });
    }
  });

  it("validation is pure: it only returns a row shape and never writes settings", () => {
    const input = { provider: "cashfree", entryFee: 250 } as const;
    const before = JSON.stringify(input);
    validateTournamentPaymentSettings(input, gate(SANDBOX_ENV));
    expect(JSON.stringify(input)).toBe(before);
  });
});
