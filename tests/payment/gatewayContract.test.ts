// Cashfree Phase 1 — gateway contract tests.
//
// Contract and preparation coverage only: no Cashfree driver exists yet, so
// these tests assert that the contract is expressible, that nothing is enabled,
// that idempotency is deterministic, and that existing manual payments are
// unaffected. No network, no Supabase, no provider SDK.

import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  GATEWAY_OUTCOMES,
  PaymentConfigError,
  buildGatewayIdempotencyKey,
  buildGatewayOrderId,
  gatewayOutcomeToPaymentStatus,
  getPaymentProvider,
  hasPaymentGatewayDriver,
  isGatewayOutcome,
  isGatewayReference,
  isPaymentGatewayEnabled,
  isPaymentProviderAvailable,
  isPaymentStatus,
  listPaymentGatewayDrivers,
  registerPaymentGatewayDriver,
  requirePaymentGatewayDriver,
  resetPaymentGatewayDrivers,
  type GatewayOrderRequest,
  type GatewayPaymentSnapshot,
  type GatewayWebhookVerification,
  type PaymentGatewayDriver,
} from "@/lib/payment";
import {
  REGISTRATION_PAYMENT_COLUMNS,
  REGISTRATION_PAYMENT_GATEWAY_COLUMNS,
} from "@/services/payment/payment.repo";

const PAYMENT_ID = "11111111-2222-3333-4444-555555555555";

const MIGRATION = readFileSync(
  path.join(process.cwd(), "db/migrations/20260850000000_payment_gateway_contract.sql"),
  "utf8",
);

function stubDriver(provider: PaymentGatewayDriver["provider"]): PaymentGatewayDriver {
  return {
    provider,
    createOrder: async (request: GatewayOrderRequest) => ({
      providerOrderId: request.orderId,
      paymentSessionId: "session_test",
      checkoutUrl: "https://example.test/checkout",
      providerStatus: "ACTIVE",
    }),
    getPaymentStatus: async (providerOrderId: string): Promise<GatewayPaymentSnapshot> => ({
      providerOrderId,
      providerPaymentId: "pay_test",
      providerStatus: "SUCCESS",
      outcome: "paid",
      amount: 500,
      currency: "INR",
      paidAt: "2026-01-01T00:00:00.000Z",
      failureReason: null,
    }),
    verifyWebhook: async (): Promise<GatewayWebhookVerification> => ({
      valid: false,
      event: null,
      reason: "no signing key configured",
    }),
  };
}

afterEach(() => {
  resetPaymentGatewayDrivers();
});

describe("gateway contract — nothing is enabled in Phase 1", () => {
  it("registers no drivers by default", () => {
    expect(listPaymentGatewayDrivers()).toEqual([]);
    expect(hasPaymentGatewayDriver("cashfree")).toBe(false);
  });

  it("keeps cashfree reserved, not available", () => {
    expect(isPaymentProviderAvailable("cashfree")).toBe(false);
    expect(isPaymentGatewayEnabled("cashfree")).toBe(false);
  });

  it("declares cashfree as an automatically verified, redirecting gateway", () => {
    const cashfree = getPaymentProvider("cashfree");
    expect(cashfree.method).toBe("gateway");
    expect(cashfree.capabilities.automaticVerification).toBe(true);
    expect(cashfree.capabilities.redirects).toBe(true);
  });

  it("keeps the manual provider available so existing registrations still work", () => {
    expect(isPaymentProviderAvailable("qr_upi")).toBe(true);
    expect(isPaymentGatewayEnabled("qr_upi")).toBe(false);
  });

  it("throws instead of guessing when a gateway is requested", () => {
    expect(() => requirePaymentGatewayDriver("cashfree")).toThrow(PaymentConfigError);
  });
});

describe("gateway driver registry", () => {
  it("accepts a driver only for gateway-settled providers", () => {
    expect(() => registerPaymentGatewayDriver(stubDriver("qr_upi"))).toThrow(PaymentConfigError);
    registerPaymentGatewayDriver(stubDriver("cashfree"));
    expect(hasPaymentGatewayDriver("cashfree")).toBe(true);
  });

  it("still refuses to use a registered driver while the provider is unavailable", () => {
    registerPaymentGatewayDriver(stubDriver("cashfree"));
    expect(isPaymentGatewayEnabled("cashfree")).toBe(false);
    expect(() => requirePaymentGatewayDriver("cashfree")).toThrow(/not enabled/i);
  });
});

describe("gateway outcomes map onto the existing payment state machine", () => {
  it("maps every outcome to a valid existing payment status", () => {
    for (const outcome of GATEWAY_OUTCOMES) {
      const status = gatewayOutcomeToPaymentStatus(outcome);
      expect(isPaymentStatus(status)).toBe(true);
    }
  });

  it("maps paid to approved and failure to rejected", () => {
    expect(gatewayOutcomeToPaymentStatus("paid")).toBe("approved");
    expect(gatewayOutcomeToPaymentStatus("failed")).toBe("rejected");
    expect(gatewayOutcomeToPaymentStatus("cancelled")).toBe("rejected");
    expect(gatewayOutcomeToPaymentStatus("created")).toBe("pending_verification");
    expect(gatewayOutcomeToPaymentStatus("pending")).toBe("pending_verification");
  });

  it("recognises only declared outcomes", () => {
    expect(isGatewayOutcome("paid")).toBe(true);
    expect(isGatewayOutcome("PAID")).toBe(false);
    expect(isGatewayOutcome("refunded")).toBe(false);
  });
});

describe("idempotency identifiers are deterministic", () => {
  it("produces a stable order id per payment and attempt", () => {
    expect(buildGatewayOrderId(PAYMENT_ID, 1)).toBe(buildGatewayOrderId(PAYMENT_ID, 1));
    expect(buildGatewayOrderId(PAYMENT_ID, 1)).not.toBe(buildGatewayOrderId(PAYMENT_ID, 2));
  });

  it("derives the order-creation key from the order id", () => {
    expect(buildGatewayIdempotencyKey(PAYMENT_ID, 3)).toContain(buildGatewayOrderId(PAYMENT_ID, 3));
  });

  it("fits the stored reference length", () => {
    expect(isGatewayReference(buildGatewayIdempotencyKey(PAYMENT_ID, 50))).toBe(true);
    expect(isGatewayReference("")).toBe(false);
    expect(isGatewayReference("x".repeat(129))).toBe(false);
  });

  it("rejects invalid attempt numbers and missing payment ids", () => {
    expect(() => buildGatewayOrderId("", 1)).toThrow(PaymentConfigError);
    expect(() => buildGatewayOrderId(PAYMENT_ID, 0)).toThrow(PaymentConfigError);
    expect(() => buildGatewayOrderId(PAYMENT_ID, 1.5)).toThrow(PaymentConfigError);
  });
});

describe("existing read paths are untouched", () => {
  it("keeps the default payment projection free of gateway columns", () => {
    expect(REGISTRATION_PAYMENT_COLUMNS).not.toContain("provider_order_id");
    expect(REGISTRATION_PAYMENT_COLUMNS).not.toContain("attempt_count");
  });

  it("offers gateway columns only through an explicit opt-in projection", () => {
    expect(REGISTRATION_PAYMENT_GATEWAY_COLUMNS).toContain(REGISTRATION_PAYMENT_COLUMNS);
    for (const column of [
      "provider_order_id",
      "provider_payment_id",
      "provider_status",
      "provider_idempotency_key",
      "attempt_count",
      "paid_at",
      "failure_reason",
    ]) {
      expect(REGISTRATION_PAYMENT_GATEWAY_COLUMNS).toContain(column);
    }
  });
});

describe("migration is additive and enforces idempotency in the database", () => {
  it("only adds columns", () => {
    const statements = MIGRATION.split("\n")
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    expect(statements).not.toMatch(/drop column(?! if exists provider)/i);
    expect(statements).not.toMatch(/\bupdate\s+public\./i);
    expect(statements).not.toMatch(/\bdelete\s+from\b/i);
    expect(statements).not.toMatch(/drop (table|policy|function|trigger)/i);
    expect(statements).not.toMatch(/alter type/i);
    expect(statements).not.toMatch(/\bto anon\b/i);
    expect(statements.match(/add column if not exists/gi)?.length).toBeGreaterThanOrEqual(12);
  });

  it("creates unique guards for order, payment and event identifiers", () => {
    expect(MIGRATION).toContain("registration_payments_provider_order_unique");
    expect(MIGRATION).toContain("registration_payments_provider_payment_unique");
    expect(MIGRATION).toContain("registration_payments_idempotency_key_unique");
    expect(MIGRATION).toContain("registration_payment_events_provider_event_unique");
    expect(MIGRATION.match(/create unique index/gi)?.length).toBe(4);
  });
});
