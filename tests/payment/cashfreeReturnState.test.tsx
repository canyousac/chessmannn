// @vitest-environment jsdom
// Phase 7.6 — Cashfree return / pending / retry state.
//
// The server is the only source of payment truth. The `?payment=cashfree`
// return marker must never pin a payer in "Confirming your payment", and no
// payment attempt may be created by rendering, polling or returning — only by
// an explicit user press. Manual UPI/QR behaviour is untouched.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  checkoutCtaLabel,
  resolveCheckoutState,
  type CheckoutStateInput,
} from "@/lib/payment/checkout";
import { gatewayTimelineLabel } from "@/lib/payment/organizerWording";
import { gatewayOutcomeToPaymentStatus } from "@/lib/payment/gateway";
import { normalizeCashfreeStatus } from "@/lib/payment/cashfree/status";

const startCalls = { count: 0 };
const syncCalls = { count: 0 };
let syncResponse: Record<string, unknown> = { ok: true, result: "pending", paymentStatus: null };

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) =>
    (fn as { __kind: string }).__kind === "start"
      ? async () => {
          startCalls.count += 1;
          return { ok: true, paymentSessionId: "session_1", mode: "sandbox" };
        }
      : async () => {
          syncCalls.count += 1;
          return syncResponse;
        },
}));

vi.mock("@/services/payment/cashfreeCheckout.functions", () => ({
  startCashfreeCheckout: { __kind: "start" },
  syncCashfreeCheckout: { __kind: "sync" },
}));

vi.mock("@/components/payment/cashfree-sdk", () => ({
  openCashfreeCheckout: async () => undefined,
}));

const { CashfreeCheckoutPanel } = await import("@/components/payment/CashfreeCheckoutPanel");

function state(overrides: Partial<CheckoutStateInput> = {}) {
  return resolveCheckoutState({
    paymentStatus: null,
    registrationConfirmed: false,
    starting: false,
    checkoutOpened: false,
    returned: false,
    enabled: true,
    ...overrides,
  });
}

describe("Phase 7.6 — server-authoritative return state", () => {
  it("keeps waiting only while the server still reports an undecided attempt", () => {
    const waiting = state({ returned: true, paymentStatus: "submitted" });
    expect(waiting.phase).toBe("awaiting_confirmation");
    expect(waiting.shouldPoll).toBe(true);
    expect(waiting.canPay).toBe(false);
  });

  it("leaves the confirming state the moment reconciliation reports a failure", () => {
    const failed = state({
      returned: true,
      paymentStatus: "submitted",
      syncedPaymentStatus: "rejected",
    });
    expect(failed.phase).toBe("failed");
    expect(failed.canPay).toBe(true);
    expect(failed.isRetry).toBe(true);
    expect(failed.shouldPoll).toBe(false);
    expect(checkoutCtaLabel(failed, "₹500")).toBe("Retry payment ₹500");
  });

  it("restores the Pay CTA when the server proves no attempt exists", () => {
    const none = state({ returned: true, syncResult: "no_order" });
    expect(none.phase).toBe("idle");
    expect(none.canPay).toBe(true);
    expect(none.shouldPoll).toBe(false);
    expect(checkoutCtaLabel(none, "₹500")).toBe("Pay ₹500");
  });

  it("confirms only from server truth, even without the return marker", () => {
    expect(state({ syncedPaymentStatus: "approved" }).phase).toBe("paid");
    expect(state({ returned: true, paymentStatus: "approved" }).shouldPoll).toBe(false);
  });

  it("does not re-render a previous failure over a freshly started attempt", () => {
    const retrying = state({ paymentStatus: "rejected", ignoreStaleFailure: true, starting: true });
    expect(retrying.phase).toBe("creating_order");
    const settled = state({ paymentStatus: "rejected", ignoreStaleFailure: false });
    expect(settled.phase).toBe("failed");
  });

  it("maps an abandoned Cashfree checkout to a failed, retryable payment", () => {
    const outcome = normalizeCashfreeStatus("USER_DROPPED");
    expect(gatewayOutcomeToPaymentStatus(outcome)).toBe("rejected");
  });
});

describe("Phase 7.6 — organizer timeline wording", () => {
  it("never labels a pending provider notification as a confirmation", () => {
    expect(gatewayTimelineLabel({ eventType: "gateway_webhook", toStatus: "submitted" })).toBe(
      "Payment awaiting confirmation",
    );
    expect(gatewayTimelineLabel({ eventType: "gateway_reconcile", toStatus: null })).toBe(
      "Payment awaiting confirmation",
    );
  });

  it("labels terminal outcomes by their result", () => {
    expect(gatewayTimelineLabel({ eventType: "gateway_webhook", toStatus: "approved" })).toBe(
      "Payment confirmed",
    );
    expect(gatewayTimelineLabel({ eventType: "gateway_reconcile", toStatus: "rejected" })).toBe(
      "Payment failed",
    );
  });
});

const CONTEXT = {
  registration: { status: "pending" },
  payment: { status: "submitted" },
  gateway: { enabled: true },
  requirement: { required: true, amount: 500, currency: "INR" },
  tournament: { name: "Test Open" },
} as never;

function renderPanel(props: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CashfreeCheckoutPanel context={CONTEXT} registrationToken="tok" {...props} />
    </QueryClientProvider>,
  );
}

describe("Phase 7.6 — no attempt is created without a user press", () => {
  beforeEach(() => {
    startCalls.count = 0;
    syncCalls.count = 0;
    syncResponse = { ok: true, result: "pending", paymentStatus: null };
  });
  afterEach(cleanup);

  it("polls but never starts a payment when the payer returns from the gateway", async () => {
    renderPanel({ returned: true });
    await waitFor(() => expect(syncCalls.count).toBeGreaterThan(0));
    expect(startCalls.count).toBe(0);
  });

  it("shows the retry CTA and starts an attempt only on an explicit press", async () => {
    syncResponse = { ok: true, result: "failed", paymentStatus: "rejected" };
    renderPanel({ returned: true });
    const button = await screen.findByRole("button", { name: /retry payment/i });
    expect(startCalls.count).toBe(0);
    fireEvent.click(button);
    await waitFor(() => expect(startCalls.count).toBe(1));
  });
});
