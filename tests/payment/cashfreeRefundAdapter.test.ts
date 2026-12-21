// Phase 8.3 — provider refund adapter.
//
// Every Cashfree call below goes through an INJECTED fetch. No real request is
// ever made: the driver is constructed with `fetchImpl`, and any test that let
// a request escape would fail on the recorded-call assertions.

import { describe, expect, it } from "vitest";

import {
  getPaymentProvider,
  providerSupportsRefunds,
  supportsProviderRefunds,
  isTerminalProviderRefundOutcome,
  type ProviderRefundRequest,
} from "@/lib/payment";
import { CashfreeGatewayDriver } from "@/lib/payment/cashfree/driver";
import {
  buildCashfreeRefundBody,
  minorUnitsToMajorString,
  normalizeCashfreeRefundStatus,
  validateCashfreeRefundRequest,
} from "@/lib/payment/cashfree/refund";

const SANDBOX_ENV = {
  CASHFREE_ENV: "sandbox",
  CASHFREE_APP_ID: "TEST_APP_ID_0001",
  CASHFREE_SECRET_KEY: "cfsk_ma_test_0123456789abcdef_fake",
  CASHFREE_WEBHOOK_SECRET: "whsec_cashfree_sandbox_test_secret",
  CASHFREE_SANDBOX_CHECKOUT: "true",
};

const ORDER_ID = "cmpay_11111111222233334444555555555555_1";

function request(overrides: Partial<ProviderRefundRequest> = {}): ProviderRefundRequest {
  return {
    provider: "cashfree",
    method: "gateway",
    providerOrderId: ORDER_ID,
    providerPaymentId: "5114910875",
    refundId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    amount: 150000,
    currency: "INR",
    idempotencyKey: "cm_11111111222233334444555555555555_r1",
    reason: "Withdrawn before round 1",
    ...overrides,
  };
}

/** Records every call and answers from a scripted queue. */
function fakeFetch(
  responses: { ok: boolean; status: number; body: unknown | string }[],
  behaviour: { throws?: unknown } = {},
) {
  const calls: { url: string; init: Record<string, unknown> }[] = [];
  let index = 0;
  const fetchImpl = (url: string, init: Record<string, unknown>) => {
    calls.push({ url, init });
    if (behaviour.throws) return Promise.reject(behaviour.throws);
    const next = responses[Math.min(index++, responses.length - 1)];
    return Promise.resolve({
      ok: next.ok,
      status: next.status,
      text: () =>
        Promise.resolve(typeof next.body === "string" ? next.body : JSON.stringify(next.body)),
    });
  };
  return { calls, fetchImpl: fetchImpl as never };
}

function driverWith(fetchImpl: never) {
  return new CashfreeGatewayDriver({ env: SANDBOX_ENV as never, fetchImpl });
}

describe("Phase 8.3 — refund capability is declared in the registry", () => {
  it("marks Cashfree as refund-capable and every manual provider as not", () => {
    expect(providerSupportsRefunds("cashfree")).toBe(true);
    expect(providerSupportsRefunds("qr_upi")).toBe(false);
    expect(getPaymentProvider("qr_upi").capabilities.supportsRefunds).toBe(false);
  });

  it("recognises a driver that implements the optional refund method", () => {
    const { fetchImpl } = fakeFetch([]);
    expect(supportsProviderRefunds(driverWith(fetchImpl))).toBe(true);
    expect(supportsProviderRefunds({ provider: "qr_upi" })).toBe(false);
  });
});

describe("Phase 8.3 — money conversion is integer-only", () => {
  it("converts minor units to a two-decimal major string", () => {
    expect(minorUnitsToMajorString(150000)).toBe("1500.00");
    expect(minorUnitsToMajorString(1)).toBe("0.01");
    expect(minorUnitsToMajorString(105)).toBe("1.05");
    expect(minorUnitsToMajorString(999999)).toBe("9999.99");
  });

  it("refuses a negative or fractional amount", () => {
    expect(() => minorUnitsToMajorString(-1)).toThrow(RangeError);
    expect(() => minorUnitsToMajorString(10.5)).toThrow(RangeError);
  });

  it("sends the idempotency key as the Cashfree refund id", () => {
    const body = buildCashfreeRefundBody(request());
    expect(body).toEqual({
      refund_amount: 1500,
      refund_id: "cm_11111111222233334444555555555555_r1",
      refund_note: "Withdrawn before round 1",
      refund_speed: "STANDARD",
    });
  });
});

describe("Phase 8.3 — requests are validated before any HTTP call", () => {
  it("refuses a manual payment", () => {
    expect(validateCashfreeRefundRequest(request({ method: "manual" }))).toBe("MANUAL_PAYMENT");
  });

  it("refuses a non-Cashfree provider, a bad reference, a bad key and a bad amount", () => {
    expect(validateCashfreeRefundRequest(request({ provider: "qr_upi" }))).toBe("WRONG_PROVIDER");
    expect(validateCashfreeRefundRequest(request({ providerOrderId: "" }))).toBe(
      "INVALID_ORDER_REFERENCE",
    );
    expect(validateCashfreeRefundRequest(request({ idempotencyKey: "x" }))).toBe(
      "INVALID_IDEMPOTENCY_KEY",
    );
    expect(validateCashfreeRefundRequest(request({ amount: 0 }))).toBe("INVALID_AMOUNT");
    expect(validateCashfreeRefundRequest(request({ currency: "XYZ" }))).toBe(
      "UNSUPPORTED_CURRENCY",
    );
  });

  it("accepts a well-formed gateway request", () => {
    expect(validateCashfreeRefundRequest(request())).toBeNull();
  });

  it("never touches the network for a manual payment", async () => {
    const { calls, fetchImpl } = fakeFetch([]);
    const result = await driverWith(fetchImpl).refund(request({ method: "manual" }));
    expect(calls).toHaveLength(0);
    expect(result.outcome).toBe("failed");
    expect(result.error?.code).toBe("invalid_request");
    expect(result.error?.message).toMatch(/manually/i);
  });
});

describe("Phase 8.3 — status mapping", () => {
  it("only an explicit SUCCESS is terminal success", () => {
    expect(normalizeCashfreeRefundStatus("SUCCESS")).toBe("succeeded");
    expect(normalizeCashfreeRefundStatus("PENDING")).toBe("processing");
    expect(normalizeCashfreeRefundStatus("ONHOLD")).toBe("processing");
    expect(normalizeCashfreeRefundStatus("CANCELLED")).toBe("failed");
    expect(normalizeCashfreeRefundStatus("FAILED")).toBe("failed");
  });

  it("treats an unknown or missing status as still processing", () => {
    expect(normalizeCashfreeRefundStatus("SOMETHING_NEW")).toBe("processing");
    expect(normalizeCashfreeRefundStatus(null)).toBe("processing");
  });

  it("marks only succeeded and failed as terminal", () => {
    expect(isTerminalProviderRefundOutcome("succeeded")).toBe(true);
    expect(isTerminalProviderRefundOutcome("failed")).toBe(true);
    expect(isTerminalProviderRefundOutcome("processing")).toBe(false);
    expect(isTerminalProviderRefundOutcome("unknown")).toBe(false);
  });
});

describe("Phase 8.3 — the adapter calls the sandbox refund endpoint correctly", () => {
  it("posts to the order refund endpoint with the idempotency header", async () => {
    const { calls, fetchImpl } = fakeFetch([
      {
        ok: true,
        status: 200,
        body: { cf_refund_id: 4321, refund_id: "cm_x_r1", refund_status: "PENDING" },
      },
    ]);
    await driverWith(fetchImpl).refund(request());

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.url).toBe(
      `https://sandbox.cashfree.com/pg/orders/${encodeURIComponent(ORDER_ID)}/refunds`,
    );
    expect(call.url.startsWith("https://sandbox.cashfree.com/")).toBe(true);
    expect(call.init.method).toBe("POST");

    const headers = call.init.headers as Record<string, string>;
    expect(headers["x-idempotency-key"]).toBe("cm_11111111222233334444555555555555_r1");
    expect(JSON.parse(call.init.body as string).refund_id).toBe(
      "cm_11111111222233334444555555555555_r1",
    );
  });

  it("never sends an internal refund UUID to the provider", async () => {
    const { calls, fetchImpl } = fakeFetch([
      { ok: true, status: 200, body: { refund_status: "SUCCESS" } },
    ]);
    await driverWith(fetchImpl).refund(request());
    expect(calls[0].init.body as string).not.toContain("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  });

  it("maps a SUCCESS response to a succeeded result", async () => {
    const { fetchImpl } = fakeFetch([
      {
        ok: true,
        status: 200,
        body: { cf_refund_id: 987, refund_status: "SUCCESS", refund_amount: 1500 },
      },
    ]);
    const result = await driverWith(fetchImpl).refund(request());
    expect(result).toMatchObject({
      provider: "cashfree",
      outcome: "succeeded",
      providerRefundId: "987",
      providerStatus: "SUCCESS",
      idempotencyKey: "cm_11111111222233334444555555555555_r1",
      error: null,
    });
  });

  it("maps a PENDING response to processing, not success", async () => {
    const { fetchImpl } = fakeFetch([
      { ok: true, status: 200, body: { cf_refund_id: 1, refund_status: "PENDING" } },
    ]);
    const result = await driverWith(fetchImpl).refund(request());
    expect(result.outcome).toBe("processing");
    expect(result.error).toBeNull();
  });

  it("maps a CANCELLED response to failed", async () => {
    const { fetchImpl } = fakeFetch([
      { ok: true, status: 200, body: { cf_refund_id: 2, refund_status: "CANCELLED" } },
    ]);
    const result = await driverWith(fetchImpl).refund(request());
    expect(result.outcome).toBe("failed");
    expect(result.error?.code).toBe("not_refundable");
  });
});

describe("Phase 8.3 — provider failures are normalized, never thrown", () => {
  it("maps a 401 to an authentication error", async () => {
    const { fetchImpl } = fakeFetch([
      { ok: false, status: 401, body: { message: "authentication failed", code: "auth_error" } },
    ]);
    const result = await driverWith(fetchImpl).refund(request());
    expect(result.outcome).toBe("failed");
    expect(result.error?.code).toBe("authentication_error");
    expect(result.error?.httpStatus).toBe(401);
  });

  it("maps a 409 duplicate to duplicate_refund", async () => {
    const { fetchImpl } = fakeFetch([
      { ok: false, status: 409, body: { message: "refund already exists", code: "conflict" } },
    ]);
    const result = await driverWith(fetchImpl).refund(request());
    expect(result.outcome).toBe("failed");
    expect(result.error?.code).toBe("duplicate_refund");
  });

  it("maps a 5xx to an unconfirmed outcome, never a failure", async () => {
    const { fetchImpl } = fakeFetch([{ ok: false, status: 503, body: { message: "unavailable" } }]);
    const result = await driverWith(fetchImpl).refund(request());
    expect(result.outcome).toBe("unknown");
    expect(result.error?.code).toBe("provider_unavailable");
    expect(result.error?.retryable).toBe(true);
  });

  it("maps a network failure to unknown and does not retry", async () => {
    const { calls, fetchImpl } = fakeFetch([], { throws: new TypeError("fetch failed") });
    const result = await driverWith(fetchImpl).refund(request());
    expect(calls).toHaveLength(1);
    expect(result.outcome).toBe("unknown");
    expect(result.providerRefundId).toBeNull();
  });

  it("maps an unreadable body to unknown rather than guessing", async () => {
    const { fetchImpl } = fakeFetch([{ ok: true, status: 200, body: "<html>oops</html>" }]);
    const result = await driverWith(fetchImpl).refund(request());
    expect(result.outcome).toBe("unknown");
    expect(result.error?.retryable).toBe(true);
  });

  it("never leaks the secret key in an error message", async () => {
    const { fetchImpl } = fakeFetch([{ ok: false, status: 400, body: { message: "bad request" } }]);
    const result = await driverWith(fetchImpl).refund(request());
    expect(JSON.stringify(result)).not.toContain(SANDBOX_ENV.CASHFREE_SECRET_KEY);
    expect(JSON.stringify(result)).not.toContain(SANDBOX_ENV.CASHFREE_APP_ID);
  });
});

describe("Phase 8.3 — production is refused", () => {
  it("refuses a refund when the environment is not sandbox", async () => {
    const { calls, fetchImpl } = fakeFetch([]);
    const driver = new CashfreeGatewayDriver({
      env: {
        ...SANDBOX_ENV,
        CASHFREE_ENV: "production",
        CASHFREE_SANDBOX_CHECKOUT: "false",
      } as never,
      fetchImpl,
    });
    const result = await driver.refund(request());
    expect(calls).toHaveLength(0);
    expect(result.outcome).toBe("failed");
    expect(result.error?.code).toBe("authentication_error");
  });
});
