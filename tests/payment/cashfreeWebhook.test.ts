// Cashfree Phase 3 — webhook verification, server-side truth and idempotency.
//
// No network, no Supabase, no real credential: the Cashfree API is mocked and
// the database call is captured through a fake RPC client that mirrors the
// contract of `public.gateway_apply_payment_webhook`.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildCashfreeEventId,
  computeCashfreeSignature,
  createCashfreeGatewayDriver,
  parseCashfreeWebhookPayload,
  verifyCashfreeWebhook,
  verifyCashfreeWebhookSignature,
} from "@/lib/payment/cashfree";
import { processCashfreeWebhook } from "@/services/payment/cashfreeWebhook.server";

const SECRET = "whsec_cashfree_sandbox_test_secret";
const ORDER_ID = "cmpay_11111111222233334444555555555555_1";
const NOW_MS = Date.UTC(2026, 4, 1, 10, 0, 0);
const TIMESTAMP = String(Math.floor(NOW_MS / 1000));

const ENV = {
  CASHFREE_ENV: "sandbox",
  CASHFREE_APP_ID: "TEST_APP_ID_0001",
  CASHFREE_SECRET_KEY: "cfsk_ma_test_0123456789abcdef_fake",
  CASHFREE_WEBHOOK_SECRET: SECRET,
};

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    event_time: "2026-05-01T10:00:00+05:30",
    data: {
      order: { order_id: ORDER_ID, order_amount: 500, order_currency: "INR" },
      payment: {
        cf_payment_id: 987654321,
        payment_status: "SUCCESS",
        payment_amount: 500,
        payment_currency: "INR",
        payment_completion_time: "2026-05-01T10:00:00+05:30",
      },
      ...overrides,
    },
  });
}

function signedHeaders(raw: string, timestamp = TIMESTAMP): Record<string, string> {
  return {
    "x-webhook-signature": computeCashfreeSignature(timestamp, raw, SECRET),
    "x-webhook-timestamp": timestamp,
    "x-webhook-version": "2025-01-01",
    "content-type": "application/json",
  };
}

/** Cashfree payments API response used for server-side verification. */
function paymentsResponse(status = "SUCCESS", amount = 500, currency = "INR") {
  return JSON.stringify([
    {
      cf_payment_id: 987654321,
      order_id: ORDER_ID,
      payment_status: status,
      payment_amount: amount,
      payment_currency: currency,
      payment_completion_time: "2026-05-01T04:30:00Z",
    },
  ]);
}

function driverWith(responseBody: string, status = 200) {
  const fetchImpl = vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => responseBody,
  }));
  return {
    driver: createCashfreeGatewayDriver({ env: ENV, fetchImpl: fetchImpl as never }),
    fetchImpl,
  };
}

/**
 * Minimal stand-in for the database function. It reproduces the two behaviours
 * the application depends on: the `(provider, provider_event_id)` claim and the
 * amount/currency comparison against the stored payment.
 */
function fakeSupabase(options: { amount?: number; currency?: string; status?: string } = {}) {
  const seen = new Set<string>();
  const calls: Record<string, unknown>[] = [];
  let paymentStatus = options.status ?? "pending_verification";
  const supabase = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, ...args });
      const eventId = String(args["_provider_event_id"]);
      if (seen.has(eventId)) return { data: { result: "duplicate" }, error: null };
      seen.add(eventId);
      if (args["_verified"] !== true) {
        return { data: { result: "verification_failed" }, error: null };
      }
      if (args["_outcome"] === "paid") {
        if (Number(args["_amount"]) !== (options.amount ?? 500)) {
          return { data: { result: "amount_mismatch" }, error: null };
        }
        if (String(args["_currency"]) !== (options.currency ?? "INR")) {
          return { data: { result: "currency_mismatch" }, error: null };
        }
        if (paymentStatus === "approved") return { data: { result: "already_paid" }, error: null };
        paymentStatus = "approved";
        return { data: { result: "paid", registration_confirmed: true }, error: null };
      }
      if (paymentStatus === "approved") {
        return { data: { result: "stale_ignored" }, error: null };
      }
      return {
        data: { result: args["_outcome"] === "pending" ? "pending" : "failed" },
        error: null,
      };
    },
  };
  return { supabase: supabase as never, calls, seen };
}

beforeEach(() => {
  process.env["CASHFREE_WEBHOOK_SECRET"] = SECRET;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  delete process.env["CASHFREE_WEBHOOK_SECRET"];
  vi.restoreAllMocks();
});

describe("Cashfree webhook signature verification", () => {
  it("accepts a correctly signed payload", () => {
    const raw = body();
    const check = verifyCashfreeWebhookSignature({
      rawBody: raw,
      signature: computeCashfreeSignature(TIMESTAMP, raw, SECRET),
      timestamp: TIMESTAMP,
      secret: SECRET,
      nowMs: NOW_MS,
    });
    expect(check.valid).toBe(true);
  });

  it("rejects a tampered body even when the signature header is present", () => {
    const raw = body();
    const signature = computeCashfreeSignature(TIMESTAMP, raw, SECRET);
    const tampered = raw.replace('"payment_amount":500', '"payment_amount":1');
    const check = verifyCashfreeWebhookSignature({
      rawBody: tampered,
      signature,
      timestamp: TIMESTAMP,
      secret: SECRET,
      nowMs: NOW_MS,
    });
    expect(check.valid).toBe(false);
    expect(check.reason).toBe("invalid_signature");
  });

  it("rejects a signature made with the wrong secret", () => {
    const raw = body();
    const check = verifyCashfreeWebhookSignature({
      rawBody: raw,
      signature: computeCashfreeSignature(TIMESTAMP, raw, "not-the-secret"),
      timestamp: TIMESTAMP,
      secret: SECRET,
      nowMs: NOW_MS,
    });
    expect(check.valid).toBe(false);
  });

  it("rejects a replayed delivery outside the freshness window", () => {
    const raw = body();
    const old = String(Math.floor(NOW_MS / 1000) - 60 * 60);
    const check = verifyCashfreeWebhookSignature({
      rawBody: raw,
      signature: computeCashfreeSignature(old, raw, SECRET),
      timestamp: old,
      secret: SECRET,
      nowMs: NOW_MS,
    });
    expect(check.valid).toBe(false);
    expect(check.reason).toBe("stale_timestamp");
  });

  it("refuses when no secret is configured", () => {
    const raw = body();
    const check = verifyCashfreeWebhookSignature({
      rawBody: raw,
      signature: "anything",
      timestamp: TIMESTAMP,
      secret: null,
      nowMs: NOW_MS,
    });
    expect(check.valid).toBe(false);
    expect(check.reason).toBe("missing_secret");
  });

  it("refuses a missing signature or timestamp header", () => {
    const raw = body();
    expect(
      verifyCashfreeWebhook({ rawBody: raw, headers: {}, secret: SECRET, nowMs: NOW_MS }).valid,
    ).toBe(false);
    expect(
      verifyCashfreeWebhook({
        rawBody: raw,
        headers: { "x-webhook-signature": "abc" },
        secret: SECRET,
        nowMs: NOW_MS,
      }).failure,
    ).toBe("missing_timestamp");
  });

  it("verifies the whole delivery and exposes a normalised event", () => {
    const raw = body();
    const result = verifyCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      secret: SECRET,
      nowMs: NOW_MS,
    });
    expect(result.valid).toBe(true);
    expect(result.event?.provider).toBe("cashfree");
    expect(result.event?.providerOrderId).toBe(ORDER_ID);
    expect(result.event?.outcome).toBe("paid");
  });
});

describe("Cashfree webhook payload parsing", () => {
  it("returns null for a body that is not a payment event", () => {
    expect(parseCashfreeWebhookPayload("not json")).toBeNull();
    expect(parseCashfreeWebhookPayload(JSON.stringify({ type: "X" }))).toBeNull();
    expect(parseCashfreeWebhookPayload(JSON.stringify({ type: "X", data: {} }))).toBeNull();
  });

  it("derives a stable event id for a redelivery and a distinct one per event", () => {
    const paid = parseCashfreeWebhookPayload(body());
    const paidAgain = parseCashfreeWebhookPayload(body());
    expect(buildCashfreeEventId(paid!)).toBe(buildCashfreeEventId(paidAgain!));

    const pending = parseCashfreeWebhookPayload(
      body({
        payment: { cf_payment_id: 987654321, payment_status: "PENDING", payment_amount: 500 },
      }),
    );
    expect(buildCashfreeEventId(pending!)).not.toBe(buildCashfreeEventId(paid!));
  });
});

describe("Cashfree webhook processing", () => {
  it("refuses an unsigned delivery with 401 and writes nothing", async () => {
    const raw = body();
    const { supabase, calls } = fakeSupabase();
    const { driver } = driverWith(paymentsResponse());
    const response = await processCashfreeWebhook({
      rawBody: raw,
      headers: { "content-type": "application/json" },
      supabase,
      driver,
      nowMs: NOW_MS,
    });
    expect(response.status).toBe(401);
    expect(response.body.result).toBe("unverified");
    expect(calls).toHaveLength(0);
  });

  it("verifies the payment against the Cashfree API before applying it", async () => {
    const raw = body();
    const { supabase, calls } = fakeSupabase();
    const { driver, fetchImpl } = driverWith(paymentsResponse());
    const response = await processCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      supabase,
      driver,
      nowMs: NOW_MS,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(response.body.result).toBe("paid");
    expect(calls[0]?.["_verified"]).toBe(true);
    expect(calls[0]?.["_amount"]).toBe(500);
    expect(calls[0]?.["_provider_status"]).toBe("SUCCESS");
  });

  it("applies the provider truth, not the webhook body, when they disagree", async () => {
    // Body claims SUCCESS; the Cashfree API says the payment actually failed.
    const raw = body();
    const { supabase, calls } = fakeSupabase();
    const { driver } = driverWith(paymentsResponse("FAILED"));
    const response = await processCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      supabase,
      driver,
      nowMs: NOW_MS,
    });
    expect(calls[0]?.["_outcome"]).toBe("failed");
    expect(response.body.result).toBe("failed");
  });

  it("is idempotent: a redelivery changes nothing and reports duplicate", async () => {
    const raw = body();
    const { supabase, calls } = fakeSupabase();
    const first = await processCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      supabase,
      driver: driverWith(paymentsResponse()).driver,
      nowMs: NOW_MS,
    });
    const second = await processCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      supabase,
      driver: driverWith(paymentsResponse()).driver,
      nowMs: NOW_MS,
    });
    expect(first.body.result).toBe("paid");
    expect(second.status).toBe(200);
    expect(second.body.result).toBe("duplicate");
    expect(calls[0]?.["_provider_event_id"]).toBe(calls[1]?.["_provider_event_id"]);
  });

  it("refuses an amount that does not match the stored payment", async () => {
    const raw = body();
    const { supabase } = fakeSupabase({ amount: 500 });
    const { driver } = driverWith(paymentsResponse("SUCCESS", 1));
    const response = await processCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      supabase,
      driver,
      nowMs: NOW_MS,
    });
    expect(response.status).toBe(422);
    expect(response.body.result).toBe("amount_mismatch");
  });

  it("refuses a currency that does not match the stored payment", async () => {
    const raw = body();
    const { supabase } = fakeSupabase({ currency: "INR" });
    const { driver } = driverWith(paymentsResponse("SUCCESS", 500, "USD"));
    const response = await processCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      supabase,
      driver,
      nowMs: NOW_MS,
    });
    expect(response.status).toBe(422);
    expect(response.body.result).toBe("currency_mismatch");
  });

  it("asks for a redelivery (503) when Cashfree cannot be reached", async () => {
    const raw = body();
    const { supabase, calls } = fakeSupabase();
    const { driver } = driverWith("upstream unavailable", 503);
    const response = await processCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      supabase,
      driver,
      nowMs: NOW_MS,
    });
    expect(response.status).toBe(503);
    expect(calls).toHaveLength(0);
  });

  it("refuses every delivery when the webhook secret is not configured", async () => {
    delete process.env["CASHFREE_WEBHOOK_SECRET"];
    const raw = body();
    const { supabase, calls } = fakeSupabase();
    const { driver } = driverWith(paymentsResponse());
    const response = await processCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      supabase,
      driver,
      nowMs: NOW_MS,
    });
    expect(response.status).toBe(503);
    expect(response.body.result).toBe("not_configured");
    // Diagnosable without exposing any value, and distinct from the route's
    // missing-service-role 503.
    expect(response.body.reason).toBe("missing_webhook_secret");
    expect(calls).toHaveLength(0);
  });

  it("a verified delivery for an order Cashfree does not know is refused, never approved", async () => {
    const raw = body();
    const calls: Record<string, unknown>[] = [];
    // Mirrors the deployed database function: no payment row carries this
    // provider order id, so the only possible answer is `unknown_order`.
    const supabase = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, ...args });
        return { data: { result: "unknown_order" }, error: null };
      },
    } as never;
    const { driver } = driverWith(JSON.stringify({ message: "order does not exist" }), 404);
    const response = await processCashfreeWebhook({
      rawBody: raw,
      headers: signedHeaders(raw),
      supabase,
      driver,
      nowMs: NOW_MS,
    });
    expect(response.status).toBe(404);
    expect(response.body.result).toBe("unknown_order");
    // The refusal is recorded as unverified; nothing is ever approved.
    expect(calls[0]?.["_verified"]).toBe(false);
  });
});

describe("Phase 3 boundaries", () => {
  it("the webhook route never imports the service role client at module scope", () => {
    const source = readFileSync("src/routes/api/public/payment/cashfree-webhook.ts", "utf8");
    expect(source).not.toMatch(/^import .*client\.server/m);
    expect(source).toContain("await Promise.all");
  });

  it("the database function is granted to service_role only", () => {
    const sql = readFileSync(
      "db/migrations/20260851000000_cashfree_webhook_processing.sql",
      "utf8",
    );
    expect(sql).toContain("grant execute on function public.gateway_apply_payment_webhook");
    expect(sql).toContain("to service_role;");
    expect(sql).not.toMatch(/to (anon|authenticated)/);
  });

  it("Cashfree is still unavailable to participants", async () => {
    const { isPaymentGatewayEnabled, listAvailablePaymentProviders } =
      await import("@/lib/payment");
    expect(isPaymentGatewayEnabled("cashfree")).toBe(false);
    expect(listAvailablePaymentProviders().map((p) => p.id)).toEqual(["qr_upi"]);
  });
});
