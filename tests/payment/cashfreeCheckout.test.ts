// Cashfree Phase 5 — participant checkout: gate, state machine, requirement and
// server orchestration.
//
// No network, no Supabase, no real credential. The Cashfree order layer is
// mocked and the database is a fake RPC client mirroring the Phase 5 SQL
// contract, so every rule below is asserted without leaving the process.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkoutCtaLabel, resolvePaymentRequirement, resolveCheckoutState } from "@/lib/payment";
import { resolveCashfreeCheckoutGate } from "@/lib/payment/cashfree/enablement";

vi.mock("@/services/payment/cashfreeGateway.server", () => ({
  ensureCashfreeOrder: vi.fn(),
  buildCashfreeReturnUrl: vi.fn(() => "https://example.test/status/tok?payment=cashfree"),
}));

import { ensureCashfreeOrder } from "@/services/payment/cashfreeGateway.server";
import {
  CashfreeCheckoutUnavailable,
  startCashfreeCheckout,
  syncCashfreeCheckout,
  toCheckoutFailure,
} from "@/services/payment/cashfreeCheckout.server";

const SANDBOX_ENV = {
  CASHFREE_ENV: "sandbox",
  CASHFREE_APP_ID: "TEST_APP_ID_0001",
  CASHFREE_SECRET_KEY: "cfsk_ma_test_0123456789abcdef_fake",
  CASHFREE_WEBHOOK_SECRET: "whsec_cashfree_sandbox_test_secret",
  CASHFREE_SANDBOX_CHECKOUT: "true",
};

const TOKEN = "reg_token_phase5_participant";
const ORDER_ID = "cmpay_11111111222233334444555555555555_1";

/** Fake Supabase: records every RPC and answers from a scripted table. */
function fakeSupabase(answers: Record<string, unknown | (() => unknown)>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    calls,
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      const answer = answers[fn];
      const data = typeof answer === "function" ? (answer as () => unknown)() : answer;
      return Promise.resolve({ data: data ?? null, error: null });
    },
  };
  return client as typeof client & Record<string, never>;
}

function intent(overrides: Record<string, unknown> = {}) {
  return {
    action: "created",
    payment_id: "11111111-2222-3333-4444-555555555555",
    payment_status: "submitted",
    registration_status: "payment_pending",
    provider_order_id: null,
    amount: "500.00",
    currency: "INR",
    attempt: 1,
    ...overrides,
  };
}

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    registration_status: "payment_pending",
    payment_id: "11111111-2222-3333-4444-555555555555",
    payment_status: "submitted",
    provider_order_id: ORDER_ID,
    provider_status: "ACTIVE",
    amount: "500.00",
    currency: "INR",
    attempt: 1,
    paid_at: null,
    failure_reason: null,
    ...overrides,
  };
}

function fakeDriver(status: Record<string, unknown>) {
  return {
    id: "cashfree",
    environment: "sandbox",
    getPaymentStatus: vi.fn(async () => status),
    getPaymentSessionId: vi.fn(async () => "session_resumed_1"),
  } as never;
}

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  Object.assign(process.env, SANDBOX_ENV);
  vi.mocked(ensureCashfreeOrder).mockReset();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------

describe("Phase 5 — sandbox enablement gate", () => {
  it("is off unless the deployment explicitly opts in", () => {
    const gate = resolveCashfreeCheckoutGate({ ...SANDBOX_ENV, CASHFREE_SANDBOX_CHECKOUT: "" });
    expect(gate.enabled).toBe(false);
    expect(gate.reason).toBe("not_opted_in");
  });

  it("enables sandbox checkout when opted in with sandbox credentials", () => {
    const gate = resolveCashfreeCheckoutGate(SANDBOX_ENV);
    expect(gate).toMatchObject({ enabled: true, environment: "sandbox", reason: "enabled" });
  });

  it("refuses production even when opted in with production credentials", () => {
    const gate = resolveCashfreeCheckoutGate({
      ...SANDBOX_ENV,
      CASHFREE_ENV: "production",
      CASHFREE_SECRET_KEY: "cfsk_prod_0123456789abcdef_fake",
    });
    expect(gate.enabled).toBe(false);
    expect(["production_not_allowed", "missing_credentials"]).toContain(gate.reason);
  });

  it("stays off when credentials are missing", () => {
    const gate = resolveCashfreeCheckoutGate({ CASHFREE_SANDBOX_CHECKOUT: "1" });
    expect(gate).toMatchObject({ enabled: false, reason: "missing_credentials" });
  });
});

describe("Phase 5 — payment requirement", () => {
  it("treats a gateway tournament as ready without an organizer QR row", () => {
    const requirement = resolvePaymentRequirement({
      settings: { entryFee: 500, currency: "INR", provider: "cashfree" },
      method: null,
    });
    expect(requirement).toMatchObject({
      required: true,
      ready: true,
      method: "gateway",
      provider: "cashfree",
      requiresProofUpload: false,
    });
  });

  it("leaves the manual qr_upi rules untouched", () => {
    const requirement = resolvePaymentRequirement({
      settings: { entryFee: 500, currency: "INR", provider: "qr_upi" },
      method: null,
    });
    expect(requirement.ready).toBe(false);
    expect(requirement.required).toBe(true);
  });
});

describe("Phase 5 — checkout state machine", () => {
  const base = {
    paymentStatus: null,
    registrationConfirmed: false,
    starting: false,
    checkoutOpened: false,
    returned: false,
    enabled: true,
  } as const;

  it("offers the pay CTA when idle", () => {
    const state = resolveCheckoutState(base);
    expect(state.phase).toBe("idle");
    expect(state.canPay).toBe(true);
    expect(checkoutCtaLabel(state, "₹500")).toBe("Pay ₹500");
  });

  it("never offers checkout when the gate is closed", () => {
    expect(resolveCheckoutState({ ...base, enabled: false })).toMatchObject({
      phase: "unavailable",
      canPay: false,
      shouldPoll: false,
    });
  });

  it("waits for verified truth after the payer returns", () => {
    const state = resolveCheckoutState({ ...base, returned: true });
    expect(state.phase).toBe("awaiting_confirmation");
    expect(state.canPay).toBe(false);
    expect(state.shouldPoll).toBe(true);
  });

  it("marks paid only from the server-side payment status", () => {
    expect(resolveCheckoutState({ ...base, paymentStatus: "approved" }).phase).toBe("paid");
    expect(resolveCheckoutState({ ...base, checkoutOpened: true, returned: true }).phase).toBe(
      "awaiting_confirmation",
    );
  });

  it("allows a retry after a rejected payment", () => {
    const state = resolveCheckoutState({ ...base, paymentStatus: "rejected" });
    expect(state).toMatchObject({ phase: "failed", canPay: true, isRetry: true });
    expect(checkoutCtaLabel(state, "₹500")).toBe("Retry payment ₹500");
  });
});

describe("Phase 5 — startCashfreeCheckout", () => {
  it("refuses when the deployment has not opted in", async () => {
    process.env["CASHFREE_SANDBOX_CHECKOUT"] = "";
    const supabase = fakeSupabase({});
    await expect(startCashfreeCheckout(supabase as never, TOKEN)).rejects.toBeInstanceOf(
      CashfreeCheckoutUnavailable,
    );
    expect(supabase.calls).toHaveLength(0);
  });

  it("prepares the intent server-side and returns only a session handle", async () => {
    vi.mocked(ensureCashfreeOrder).mockResolvedValue({
      paymentId: "11111111-2222-3333-4444-555555555555",
      providerOrderId: ORDER_ID,
      paymentSessionId: "session_new_1",
      providerStatus: "ACTIVE",
      amount: 500,
      currency: "INR",
      returnUrl: "https://example.test/status/tok?payment=cashfree",
      attempt: 1,
      reused: false,
    } as never);

    const supabase = fakeSupabase({ gateway_prepare_payment_intent_with_coupon: intent() });
    const outcome = await startCashfreeCheckout(supabase as never, TOKEN, fakeDriver({}));

    expect(supabase.calls[0]).toMatchObject({
      fn: "gateway_prepare_payment_intent_with_coupon",
      args: {
        _registration_token: TOKEN,
        _provider: "cashfree",
        _coupon_code: null,
        _reuse_saved_coupon: true,
      },
    });
    expect(outcome).toMatchObject({
      paymentSessionId: "session_new_1",
      providerOrderId: ORDER_ID,
      mode: "sandbox",
      amount: 500,
      currency: "INR",
      alreadyPaid: false,
    });
    expect(JSON.stringify(outcome)).not.toContain(SANDBOX_ENV.CASHFREE_SECRET_KEY);
  });

  it("passes the entered code for authoritative server validation", async () => {
    vi.mocked(ensureCashfreeOrder).mockResolvedValue({
      paymentId: "11111111-2222-3333-4444-555555555555",
      providerOrderId: ORDER_ID,
      paymentSessionId: "session_coupon_1",
      providerStatus: "ACTIVE",
      amount: 250,
      currency: "INR",
      returnUrl: "https://example.test/status/tok?payment=cashfree",
      attempt: 1,
      reused: false,
    } as never);

    const supabase = fakeSupabase({
      gateway_prepare_payment_intent_with_coupon: intent({ amount: "250.00" }),
    });
    await startCashfreeCheckout(supabase as never, TOKEN, fakeDriver({}), "SAVE50");

    expect(supabase.calls[0]).toMatchObject({
      fn: "gateway_prepare_payment_intent_with_coupon",
      args: {
        _registration_token: TOKEN,
        _provider: "cashfree",
        _coupon_code: "SAVE50",
        _reuse_saved_coupon: false,
      },
    });
  });

  it("resumes an in-flight order instead of creating a second one", async () => {
    vi.mocked(ensureCashfreeOrder).mockResolvedValue({
      paymentId: "11111111-2222-3333-4444-555555555555",
      providerOrderId: ORDER_ID,
      paymentSessionId: null,
      providerStatus: "ACTIVE",
      amount: 500,
      currency: "INR",
      returnUrl: "https://example.test/status/tok?payment=cashfree",
      attempt: 1,
      reused: true,
    } as never);

    const supabase = fakeSupabase({
      gateway_prepare_payment_intent_with_coupon: intent({ action: "reused" }),
    });
    const outcome = await startCashfreeCheckout(supabase as never, TOKEN, fakeDriver({}));

    expect(outcome.reused).toBe(true);
    expect(outcome.providerOrderId).toBe(ORDER_ID);
    expect(outcome.paymentSessionId).toBe("session_resumed_1");
    expect(vi.mocked(ensureCashfreeOrder)).toHaveBeenCalledTimes(1);
  });

  it("short-circuits a payment that is already verified", async () => {
    const supabase = fakeSupabase({
      gateway_prepare_payment_intent_with_coupon: intent({
        action: "already_paid",
        payment_status: "approved",
        provider_order_id: ORDER_ID,
      }),
    });
    const outcome = await startCashfreeCheckout(supabase as never, TOKEN, fakeDriver({}));
    expect(outcome).toMatchObject({ alreadyPaid: true, paymentStatus: "approved" });
    expect(vi.mocked(ensureCashfreeOrder)).not.toHaveBeenCalled();
  });
});

describe("Phase 5 — server-side reconciliation", () => {
  it("does nothing when no provider order exists yet", async () => {
    const supabase = fakeSupabase({
      gateway_payment_snapshot: snapshot({ provider_order_id: null }),
    });
    const outcome = await syncCashfreeCheckout(supabase as never, TOKEN, fakeDriver({}));
    expect(outcome.result).toBe("no_order");
    expect(supabase.calls.some((c) => c.fn === "gateway_apply_payment_webhook")).toBe(false);
  });

  it("reports already_paid without calling the provider again", async () => {
    const driver = fakeDriver({});
    const supabase = fakeSupabase({
      gateway_payment_snapshot: snapshot({ payment_status: "approved" }),
    });
    const outcome = await syncCashfreeCheckout(supabase as never, TOKEN, driver);
    expect(outcome.result).toBe("already_paid");
  });

  it("stays pending while the provider order is only created", async () => {
    const supabase = fakeSupabase({ gateway_payment_snapshot: snapshot() });
    const outcome = await syncCashfreeCheckout(
      supabase as never,
      TOKEN,
      fakeDriver({ outcome: "created", providerStatus: "ACTIVE" }),
    );
    expect(outcome.result).toBe("pending");
    expect(supabase.calls.some((c) => c.fn === "gateway_apply_payment_webhook")).toBe(false);
  });

  it("applies a paid provider outcome through the same atomic webhook function", async () => {
    let snapshotCalls = 0;
    const supabase = fakeSupabase({
      gateway_payment_snapshot: () => {
        snapshotCalls += 1;
        return snapshotCalls === 1
          ? snapshot()
          : snapshot({ payment_status: "approved", registration_status: "approved" });
      },
      gateway_apply_payment_webhook: { result: "paid" },
    });

    const outcome = await syncCashfreeCheckout(
      supabase as never,
      TOKEN,
      fakeDriver({
        outcome: "paid",
        providerPaymentId: "987654321",
        providerStatus: "SUCCESS",
        amount: 500,
        currency: "INR",
        paidAt: "2026-05-01T10:00:00.000Z",
        failureReason: null,
      }),
    );

    const apply = supabase.calls.find((c) => c.fn === "gateway_apply_payment_webhook");
    expect(apply).toBeDefined();
    expect(apply!.args).toMatchObject({
      _provider: "cashfree",
      _provider_order_id: ORDER_ID,
      _outcome: "paid",
      _amount: 500,
      _currency: "INR",
      _verified: true,
    });
    // Deterministic event id ⇒ replaying a reconciliation is idempotent.
    expect(String(apply!.args["_provider_event_id"])).toContain(ORDER_ID);
    expect(outcome.result).toBe("paid");
    expect(outcome.snapshot.paymentStatus).toBe("approved");
  });

  it("degrades safely when the provider cannot be reached", async () => {
    const driver = {
      id: "cashfree",
      environment: "sandbox",
      getPaymentStatus: vi.fn(async () => {
        throw new Error("network down");
      }),
      getPaymentSessionId: vi.fn(),
    } as never;
    const supabase = fakeSupabase({ gateway_payment_snapshot: snapshot() });
    const outcome = await syncCashfreeCheckout(supabase as never, TOKEN, driver);
    expect(outcome.result).toBe("provider_unavailable");
    expect(supabase.calls.some((c) => c.fn === "gateway_apply_payment_webhook")).toBe(false);
  });
});

describe("Phase 5 — safe failure mapping", () => {
  it("maps known refusals to participant-safe messages", () => {
    expect(toCheckoutFailure(new Error("PAYMENT_ATTEMPT_LIMIT")).reason).toBe(
      "PAYMENT_ATTEMPT_LIMIT",
    );
    expect(toCheckoutFailure(new Error("PAYMENT_REGISTRATION_NOT_FOUND")).message).not.toContain(
      "PAYMENT_",
    );
    expect(toCheckoutFailure(new CashfreeCheckoutUnavailable("not_opted_in")).reason).toBe(
      "not_opted_in",
    );
    expect(toCheckoutFailure(new Error("boom"))).toMatchObject({ reason: "error" });
  });
});

describe("Phase 5 — participant surfaces", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("removes manual screenshot upload from the gateway registration flow", () => {
    const step = read("src/components/registration/public/PaymentStep.tsx");
    const gatewayBranch = step.slice(step.indexOf('requirement.method === "gateway"'));
    const manualBranch = gatewayBranch.slice(0, gatewayBranch.indexOf("return (\n    <div"));
    expect(manualBranch).not.toContain("PaymentProofUploader");
    expect(gatewayBranch).toContain("CashfreeCheckoutPanel");
    // The manual flow itself is still present for qr_upi tournaments.
    expect(step).toContain("PaymentProofUploader");
  });

  it("keeps every Cashfree credential out of the client components", () => {
    for (const file of [
      "src/components/payment/CashfreeCheckoutPanel.tsx",
      "src/components/payment/CashfreeReturnStatus.tsx",
      "src/components/payment/cashfree-sdk.ts",
    ]) {
      const source = read(file);
      expect(source).not.toContain("CASHFREE_SECRET_KEY");
      expect(source).not.toContain("CASHFREE_APP_ID");
      expect(source).not.toContain("CASHFREE_WEBHOOK_SECRET");
      expect(source).not.toContain("process.env");
      expect(source).not.toMatch(/client\.server|supabaseAdmin/);
    }
  });
});
