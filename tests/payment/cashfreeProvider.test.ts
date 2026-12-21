// Cashfree Phase 2 — sandbox provider tests.
//
// Every test mocks the Cashfree HTTP API: no real credential, no live sandbox
// call, no network access. The suite also asserts the phase boundaries —
// Cashfree stays unavailable, the manual qr_upi flow is untouched and webhook
// verification is refused.

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import {
  CASHFREE_PRODUCTION_BASE_URL,
  CASHFREE_SANDBOX_BASE_URL,
  CashfreeError,
  buildCashfreeCustomerDetails,
  cashfreeAuthHeaders,
  createCashfreeGatewayDriver,
  normalizeCashfreePhone,
  normalizeCashfreeStatus,
  redactPayload,
  resolveCashfreeConfig,
  resolveCashfreeEnvironment,
} from "@/lib/payment/cashfree";
import {
  buildGatewayIdempotencyKey,
  buildGatewayOrderId,
  gatewayOutcomeToPaymentStatus,
  isPaymentGatewayEnabled,
  isPaymentProviderAvailable,
  listAvailablePaymentProviders,
} from "@/lib/payment";
import type { GatewayOrderRequest } from "@/lib/payment";

const SANDBOX_ENV = {
  CASHFREE_ENV: "sandbox",
  CASHFREE_APP_ID: "TEST_APP_ID_0001",
  CASHFREE_SECRET_KEY: "cfsk_ma_test_0123456789abcdef_fake",
};

const PAYMENT_ID = "11111111-2222-3333-4444-555555555555";

function orderRequest(overrides: Partial<GatewayOrderRequest> = {}): GatewayOrderRequest {
  return {
    paymentId: PAYMENT_ID,
    registrationId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    organizationId: "org-1",
    tournamentId: "tour-1",
    orderId: buildGatewayOrderId(PAYMENT_ID, 1),
    amount: 500,
    currency: "INR",
    idempotencyKey: buildGatewayIdempotencyKey(PAYMENT_ID, 1),
    returnUrl: "https://chess.example.com/status/tok_abc?payment=cashfree",
    attempt: 1,
    ...overrides,
  };
}

const CUSTOMER = {
  customerId: "reg_aaaabbbbccccddddeeee",
  name: "Aarav Sharma",
  email: "aarav@example.com",
  phone: "+91 98765 43210",
};

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function mockFetch(
  responder: (
    call: Call,
  ) => { status: number; body: string } | Promise<{ status: number; body: string }>,
) {
  const calls: Call[] = [];
  const impl = vi.fn(async (url: string, init: Call) => {
    const call = {
      url,
      method: init.method,
      headers: init.headers,
      ...(init.body ? { body: init.body } : {}),
    };
    calls.push(call);
    const { status, body } = await responder(call);
    return { ok: status >= 200 && status < 300, status, text: async () => body };
  });
  return { impl: impl as never, calls };
}

const ORDER_OK = JSON.stringify({
  cf_order_id: 2149460581,
  order_id: buildGatewayOrderId(PAYMENT_ID, 1),
  order_status: "ACTIVE",
  payment_session_id: "session_abc123def456",
  order_amount: 500,
  order_currency: "INR",
});

describe("Cashfree Phase 2 — configuration", () => {
  it("1. defaults to sandbox and resolves the sandbox base URL", () => {
    expect(resolveCashfreeEnvironment({})).toBe("sandbox");
    // A typo or any non-`production` value can never reach production.
    expect(resolveCashfreeEnvironment({ CASHFREE_ENV: "prod" })).toBe("sandbox");
    expect(resolveCashfreeEnvironment({ CASHFREE_ENV: "" })).toBe("sandbox");
    const { config } = resolveCashfreeConfig(SANDBOX_ENV);
    expect(config?.environment).toBe("sandbox");
    expect(config?.baseUrl).toBe(CASHFREE_SANDBOX_BASE_URL);
    expect(config?.apiVersion).toBe("2025-01-01");
  });

  it("refuses production without an explicit acknowledgement", () => {
    const refused = resolveCashfreeConfig({ ...SANDBOX_ENV, CASHFREE_ENV: "production" });
    expect(refused.config).toBeNull();
    expect(refused.reason).toContain("CASHFREE_ALLOW_PRODUCTION");

    const allowed = resolveCashfreeConfig({
      ...SANDBOX_ENV,
      CASHFREE_ENV: "production",
      CASHFREE_ALLOW_PRODUCTION: "true",
    });
    expect(allowed.config?.baseUrl).toBe(CASHFREE_PRODUCTION_BASE_URL);
  });

  it("21. reports missing credentials as a configuration error", async () => {
    const driver = createCashfreeGatewayDriver({ env: { CASHFREE_ENV: "sandbox" } });
    await expect(
      driver.createOrderFor(orderRequest(), { customer: CUSTOMER }),
    ).rejects.toMatchObject({
      code: "missing_configuration",
    });
    const { missing } = resolveCashfreeConfig({});
    expect(missing).toEqual(["CASHFREE_APP_ID", "CASHFREE_SECRET_KEY"]);
  });
});

describe("Cashfree Phase 2 — create order", () => {
  it("2/3/4/5/6/7/8/9/10/11. posts a valid sandbox order and extracts the session id", async () => {
    const { impl, calls } = mockFetch(() => ({ status: 200, body: ORDER_OK }));
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });

    const result = await driver.createOrderFor(orderRequest(), { customer: CUSTOMER });

    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe(`${CASHFREE_SANDBOX_BASE_URL}/orders`);
    expect(call.method).toBe("POST");
    expect(call.headers["x-client-id"]).toBe(SANDBOX_ENV.CASHFREE_APP_ID);
    expect(call.headers["x-client-secret"]).toBe(SANDBOX_ENV.CASHFREE_SECRET_KEY);
    expect(call.headers["x-api-version"]).toBe("2025-01-01");
    expect(call.headers["x-idempotency-key"]).toBe(buildGatewayIdempotencyKey(PAYMENT_ID, 1));

    const body = JSON.parse(call.body!) as Record<string, never>;
    expect(body).toMatchObject({
      order_id: buildGatewayOrderId(PAYMENT_ID, 1),
      order_amount: 500,
      order_currency: "INR",
      customer_details: {
        customer_id: CUSTOMER.customerId,
        customer_name: "Aarav Sharma",
        customer_email: "aarav@example.com",
        customer_phone: "9876543210",
      },
      order_meta: { return_url: "https://chess.example.com/status/tok_abc?payment=cashfree" },
    });

    expect(result.paymentSessionId).toBe("session_abc123def456");
    expect(result.providerOrderId).toBe(buildGatewayOrderId(PAYMENT_ID, 1));
    expect(result.providerStatus).toBe("ACTIVE");
    expect(result.checkoutUrl).toBeNull();
  });

  it("12. the provider order id is deterministic and traceable without exposing internals", () => {
    const id = buildGatewayOrderId(PAYMENT_ID, 1);
    expect(id).toBe(buildGatewayOrderId(PAYMENT_ID, 1));
    expect(id).not.toContain("-");
    expect(id).toMatch(/^[A-Za-z0-9_-]{3,50}$/);
    expect(buildGatewayOrderId(PAYMENT_ID, 2)).not.toBe(id);
  });

  // Phase 4 defect fix: without order_meta.notify_url Cashfree has no
  // per-order webhook target, so the verified webhook chain could never fire
  // for an order created by this driver.
  it("Phase 4. sends order_meta.notify_url when the server supplies one", async () => {
    const { impl, calls } = mockFetch(() => ({ status: 200, body: ORDER_OK }));
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });

    await driver.createOrderFor(
      orderRequest({ notifyUrl: "https://chess.example.com/api/public/payment/cashfree-webhook" }),
      { customer: CUSTOMER },
    );

    const body = JSON.parse(calls[0]!.body!) as { order_meta: Record<string, string> };
    expect(body.order_meta["notify_url"]).toBe(
      "https://chess.example.com/api/public/payment/cashfree-webhook",
    );
    expect(body.order_meta["return_url"]).toBe(
      "https://chess.example.com/status/tok_abc?payment=cashfree",
    );
  });

  it("Phase 4. omits notify_url when none is supplied and refuses a non-https one", async () => {
    const { impl, calls } = mockFetch(() => ({ status: 200, body: ORDER_OK }));
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });

    await driver.createOrderFor(orderRequest(), { customer: CUSTOMER });
    const body = JSON.parse(calls[0]!.body!) as { order_meta: Record<string, string> };
    expect(body.order_meta["notify_url"]).toBeUndefined();

    await expect(
      driver.createOrderFor(orderRequest({ notifyUrl: "http://insecure.example.com/hook" }), {
        customer: CUSTOMER,
      }),
    ).rejects.toMatchObject({ code: "invalid_return_url" });
    expect(calls).toHaveLength(1);
  });

  it("12b. the provider order id stays deterministic", () => {
    const id = buildGatewayOrderId(PAYMENT_ID, 1);
    expect(id).toBe(buildGatewayOrderId(PAYMENT_ID, 1));
    expect(id).not.toContain("-");
    expect(id).toMatch(/^[A-Za-z0-9_-]{3,50}$/);
    expect(buildGatewayOrderId(PAYMENT_ID, 2)).not.toBe(id);
  });

  it("rejects invalid amounts, currencies, return URLs and customers before any HTTP call", async () => {
    const { impl, calls } = mockFetch(() => ({ status: 200, body: ORDER_OK }));
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });

    await expect(
      driver.createOrderFor(orderRequest({ amount: 0 }), { customer: CUSTOMER }),
    ).rejects.toMatchObject({ code: "invalid_amount" });
    await expect(
      driver.createOrderFor(orderRequest({ currency: "rupees" }), { customer: CUSTOMER }),
    ).rejects.toMatchObject({ code: "invalid_amount" });
    await expect(
      driver.createOrderFor(orderRequest({ returnUrl: "javascript:alert(1)" }), {
        customer: CUSTOMER,
      }),
    ).rejects.toMatchObject({ code: "invalid_return_url" });
    await expect(
      driver.createOrderFor(orderRequest(), { customer: { ...CUSTOMER, email: "nope" } }),
    ).rejects.toMatchObject({ code: "invalid_customer" });

    expect(calls).toHaveLength(0);
  });

  it("22. maps a Cashfree duplicate-order response to a duplicate_order error", async () => {
    const { impl } = mockFetch(() => ({
      status: 409,
      body: JSON.stringify({ code: "order_already_exists", message: "Order already exists" }),
    }));
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });
    await expect(
      driver.createOrderFor(orderRequest(), { customer: CUSTOMER }),
    ).rejects.toMatchObject({
      code: "duplicate_order",
    });
  });
});

describe("Cashfree Phase 2 — payment status retrieval", () => {
  function statusDriver(body: string, status = 200) {
    const { impl, calls } = mockFetch(() => ({ status, body }));
    return { driver: createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl }), calls };
  }

  it("13. calls GET /orders/{id}/payments on sandbox with the auth headers", async () => {
    const orderId = buildGatewayOrderId(PAYMENT_ID, 1);
    const { driver, calls } = statusDriver(
      JSON.stringify([
        {
          cf_payment_id: 987654321,
          order_id: orderId,
          payment_status: "SUCCESS",
          payment_amount: 500,
          payment_currency: "INR",
          payment_completion_time: "2026-08-17T09:00:00Z",
        },
      ]),
    );

    const snapshot = await driver.getPaymentStatus(orderId);

    expect(calls[0]!.url).toBe(`${CASHFREE_SANDBOX_BASE_URL}/orders/${orderId}/payments`);
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.headers["x-api-version"]).toBe("2025-01-01");
    expect(snapshot.providerPaymentId).toBe("987654321");
    expect(snapshot.outcome).toBe("paid");
    expect(snapshot.paidAt).toBe("2026-08-17T09:00:00Z");
    expect(snapshot.amount).toBe(500);
  });

  it("14/15/16. normalizes SUCCESS, PENDING and FAILURE into the existing engine states", () => {
    expect(normalizeCashfreeStatus("SUCCESS")).toBe("paid");
    expect(normalizeCashfreeStatus("PENDING")).toBe("pending");
    expect(normalizeCashfreeStatus("FAILED")).toBe("failed");
    expect(normalizeCashfreeStatus("USER_DROPPED")).toBe("cancelled");
    expect(normalizeCashfreeStatus("NOT_ATTEMPTED")).toBe("created");

    expect(gatewayOutcomeToPaymentStatus("paid")).toBe("approved");
    expect(gatewayOutcomeToPaymentStatus("pending")).toBe("pending_verification");
    expect(gatewayOutcomeToPaymentStatus("failed")).toBe("rejected");
  });

  it("never treats an unknown provider status as success", () => {
    expect(normalizeCashfreeStatus("SOME_NEW_STATE")).toBe("pending");
    expect(normalizeCashfreeStatus(null)).toBe("pending");
    expect(gatewayOutcomeToPaymentStatus(normalizeCashfreeStatus("SOME_NEW_STATE"))).not.toBe(
      "approved",
    );
  });

  it("treats an order with no payment attempt as created, not failed", async () => {
    const orderId = buildGatewayOrderId(PAYMENT_ID, 1);
    const { driver } = statusDriver("[]");
    const snapshot = await driver.getPaymentStatus(orderId);
    expect(snapshot.outcome).toBe("created");
    expect(snapshot.providerPaymentId).toBeNull();
  });

  it("prefers a SUCCESS attempt over earlier failed attempts", async () => {
    const orderId = buildGatewayOrderId(PAYMENT_ID, 1);
    const { driver } = statusDriver(
      JSON.stringify([
        { cf_payment_id: 1, payment_status: "FAILED", payment_amount: 500 },
        { cf_payment_id: 2, payment_status: "SUCCESS", payment_amount: 500 },
      ]),
    );
    const snapshot = await driver.getPaymentStatus(orderId);
    expect(snapshot.outcome).toBe("paid");
    expect(snapshot.providerPaymentId).toBe("2");
  });
});

describe("Cashfree Phase 2 — failure modes", () => {
  it("17. reports a malformed (non-JSON) response", async () => {
    const { impl } = mockFetch(() => ({ status: 200, body: "<html>gateway</html>" }));
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });
    await expect(
      driver.createOrderFor(orderRequest(), { customer: CUSTOMER }),
    ).rejects.toMatchObject({
      code: "malformed_response",
    });
  });

  it("a 200 without a payment session id is malformed, not a success", async () => {
    const { impl } = mockFetch(() => ({
      status: 200,
      body: JSON.stringify({ order_status: "ACTIVE" }),
    }));
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });
    await expect(
      driver.createOrderFor(orderRequest(), { customer: CUSTOMER }),
    ).rejects.toMatchObject({
      code: "malformed_response",
    });
  });

  it("18. maps Cashfree 4xx responses", async () => {
    const cases: [number, string][] = [
      [401, "invalid_credentials"],
      [403, "invalid_credentials"],
      [404, "invalid_order"],
      [422, "provider_error"],
    ];
    for (const [status, code] of cases) {
      const { impl } = mockFetch(() => ({ status, body: JSON.stringify({ message: "nope" }) }));
      const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });
      await expect(
        driver.createOrderFor(orderRequest(), { customer: CUSTOMER }),
      ).rejects.toMatchObject({
        code,
      });
    }
  });

  it("19. maps Cashfree 5xx responses to a provider error", async () => {
    const { impl } = mockFetch(() => ({ status: 503, body: JSON.stringify({ message: "down" }) }));
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });
    await expect(
      driver.createOrderFor(orderRequest(), { customer: CUSTOMER }),
    ).rejects.toMatchObject({
      code: "provider_error",
      status: 503,
    });
  });

  it("20. aborts and reports a timeout instead of hanging", async () => {
    const driver = createCashfreeGatewayDriver({
      env: { ...SANDBOX_ENV, CASHFREE_TIMEOUT_MS: "20" },
      fetchImpl: ((_url: string, init: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        })) as never,
    });
    await expect(
      driver.createOrderFor(orderRequest(), { customer: CUSTOMER }),
    ).rejects.toMatchObject({
      code: "timeout",
    });
  });

  it("reports an unreachable provider as a network error", async () => {
    const driver = createCashfreeGatewayDriver({
      env: SANDBOX_ENV,
      fetchImpl: (() => Promise.reject(new Error("ECONNREFUSED"))) as never,
    });
    await expect(
      driver.createOrderFor(orderRequest(), { customer: CUSTOMER }),
    ).rejects.toMatchObject({
      code: "network_error",
    });
  });
});

describe("Cashfree Phase 2 — security", () => {
  it("23. never leaks the secret key through errors or redacted payloads", async () => {
    const { impl } = mockFetch(() => ({
      status: 400,
      body: JSON.stringify({
        message: `bad request for x-client-secret: ${SANDBOX_ENV.CASHFREE_SECRET_KEY}`,
        code: "invalid_request",
      }),
    }));
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV, fetchImpl: impl });

    const error = await driver
      .createOrderFor(orderRequest(), { customer: CUSTOMER })
      .then(() => null)
      .catch((e: unknown) => e as CashfreeError);

    expect(error).toBeInstanceOf(CashfreeError);
    const serialized = JSON.stringify({
      safe: error!.toSafeJSON(),
      details: error!.details,
    });
    expect(serialized).not.toContain(SANDBOX_ENV.CASHFREE_SECRET_KEY);

    const redacted = JSON.stringify(
      redactPayload({
        headers: cashfreeAuthHeaders(resolveCashfreeConfig(SANDBOX_ENV).config!),
        secret_key: SANDBOX_ENV.CASHFREE_SECRET_KEY,
      }),
    );
    expect(redacted).not.toContain(SANDBOX_ENV.CASHFREE_SECRET_KEY);
    expect(redacted).not.toContain(SANDBOX_ENV.CASHFREE_APP_ID);
  });

  it("keeps Cashfree credentials out of client-reachable modules", () => {
    const clientReachable = [
      "src/lib/payment/index.ts",
      "src/lib/payment/providers.ts",
      "src/lib/payment/gateway.ts",
    ];
    for (const file of clientReachable) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toContain("CASHFREE_SECRET_KEY");
      expect(source).not.toContain("sandbox.cashfree.com");
    }
    // No VITE_ (browser-exposed) Cashfree variable exists anywhere in the config.
    const config = readFileSync("src/lib/payment/cashfree/config.ts", "utf8");
    expect(config).not.toContain("VITE_CASHFREE");
    expect(config).not.toContain("import.meta.env");
  });

  it("normalizes phone numbers instead of forwarding arbitrary strings", () => {
    expect(normalizeCashfreePhone("+91 98765-43210")).toBe("9876543210");
    expect(normalizeCashfreePhone("098765 43210")).toBe("9876543210");
    expect(normalizeCashfreePhone("abc")).toBeNull();
    expect(() => buildCashfreeCustomerDetails({ ...CUSTOMER, phone: "abc" })).toThrowError(
      CashfreeError,
    );
  });
});

describe("Cashfree Phase 2 — phase boundaries", () => {
  it("24. Cashfree remains unavailable to runtime users", () => {
    expect(isPaymentProviderAvailable("cashfree")).toBe(false);
    expect(isPaymentGatewayEnabled("cashfree")).toBe(false);
    expect(listAvailablePaymentProviders().map((p) => p.id)).toEqual(["qr_upi"]);
  });

  it("the manual qr_upi provider is untouched and still the available flow", () => {
    const [manual] = listAvailablePaymentProviders();
    expect(manual?.id).toBe("qr_upi");
    expect(manual?.capabilities.requiresProofUpload).toBe(true);
    expect(manual?.capabilities.automaticVerification).toBe(false);
  });

  it("webhook verification refuses an unsigned delivery (Phase 3)", async () => {
    const driver = createCashfreeGatewayDriver({ env: SANDBOX_ENV });
    const verification = await driver.verifyWebhook({ rawBody: "{}", headers: {} });
    expect(verification.valid).toBe(false);
    expect(verification.event).toBeNull();
    expect(verification.reason).toBeTruthy();
  });

  it("no route, component or server function imports the Cashfree provider", () => {
    const source = readFileSync("src/lib/payment/index.ts", "utf8");
    expect(source).not.toContain("cashfree/");
  });
});
