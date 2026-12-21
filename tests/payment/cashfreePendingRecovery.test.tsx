// @vitest-environment jsdom
// Phase 7.7 — Cashfree pending / abandoned payment recovery.
//
// A payer who presses Back inside Cashfree must never be trapped, never be told
// their payment failed on a guess, and never be nudged into paying twice. Only
// the server decides paid/failed; elapsed time only changes the wording and
// offers a safe, manual server-side re-check. Manual UPI/QR is untouched.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PENDING_RECOVERY,
  PENDING_RECOVERY_AFTER_MS,
  checkoutCtaLabel,
  resolveCheckoutState,
  resolvePendingCopy,
  type CheckoutStateInput,
} from "@/lib/payment/checkout";
import { organizerDecisionsFor } from "@/lib/payment/organizerDecision";
import { resolvePaymentRequirement } from "@/lib/payment";
import { normalizeCashfreeStatus } from "@/lib/payment/cashfree/status";
import { gatewayOutcomeToPaymentStatus } from "@/lib/payment/gateway";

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

vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ invalidate: () => Promise.resolve() }),
}));

const { CashfreeCheckoutPanel } = await import("@/components/payment/CashfreeCheckoutPanel");
const { CashfreeReturnStatus } = await import("@/components/payment/CashfreeReturnStatus");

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

const CONTEXT = {
  registration: { status: "pending", reference: "BO-0007" },
  payment: { status: "submitted" },
  gateway: { enabled: true },
  requirement: { required: true, amount: 500, currency: "INR", formattedAmount: "₹500" },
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

function renderBanner() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CashfreeReturnStatus token="tok" confirmed={false} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  startCalls.count = 0;
  syncCalls.count = 0;
  syncResponse = { ok: true, result: "pending", paymentStatus: null };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// A / B / C — the three server-authoritative return outcomes.

describe("Phase 7.7 — return outcomes are decided by the server", () => {
  it("A. a verified success confirms the payment", () => {
    const paid = state({ returned: true, syncedPaymentStatus: "approved" });
    expect(paid.phase).toBe("paid");
    expect(paid.canPay).toBe(false);
    expect(paid.canCheckStatus).toBe(false);
  });

  it("B. a definitive failure (USER_DROPPED) offers retry", () => {
    expect(gatewayOutcomeToPaymentStatus(normalizeCashfreeStatus("USER_DROPPED"))).toBe("rejected");
    const failed = state({ returned: true, syncedPaymentStatus: "rejected" });
    expect(failed.phase).toBe("failed");
    expect(checkoutCtaLabel(failed, "₹200")).toBe("Retry payment ₹200");
    expect(failed.shouldPoll).toBe(false);
  });

  it("C. a pending order keeps confirming and hides retry", () => {
    const pending = state({ returned: true, paymentStatus: "submitted", syncResult: "pending" });
    expect(pending.phase).toBe("awaiting_confirmation");
    expect(pending.title).toBe("Confirming your payment");
    expect(pending.canPay).toBe(false);
    expect(pending.isRetry).toBe(false);
    expect(pending.canCheckStatus).toBe(false);
    expect(pending.shouldPoll).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// D — the 30-second observation window.

describe("Phase 7.7 — pending recovery window", () => {
  it("D. stays pending after the window and is never converted to failed", () => {
    const late = state({
      returned: true,
      paymentStatus: "submitted",
      pendingElapsedMs: PENDING_RECOVERY_AFTER_MS,
    });
    expect(late.phase).toBe("awaiting_confirmation");
    expect(late.title).toBe(PENDING_RECOVERY.title);
    expect(late.description).toContain("Do not make another payment");
    expect(late.canPay).toBe(false);
    expect(late.isRetry).toBe(false);
    expect(late.canCheckStatus).toBe(true);
  });

  it("hides the manual check while one is already in flight", () => {
    const checking = state({
      returned: true,
      pendingElapsedMs: PENDING_RECOVERY_AFTER_MS,
      checkingStatus: true,
    });
    expect(checking.canCheckStatus).toBe(false);
  });

  it("only switches copy once the window has elapsed", () => {
    expect(resolvePendingCopy(0).recovering).toBe(false);
    expect(resolvePendingCopy(PENDING_RECOVERY_AFTER_MS - 1).recovering).toBe(false);
    expect(resolvePendingCopy(PENDING_RECOVERY_AFTER_MS).recovering).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// E / F — the safe manual check, and explicit retry.

describe("Phase 7.7 — safe recovery actions", () => {
  it("E. 'Check payment status' only re-runs server reconciliation", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderPanel({ returned: true });
    await waitFor(() => expect(syncCalls.count).toBeGreaterThan(0));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PENDING_RECOVERY_AFTER_MS + 1_000);
    });

    const button = await screen.findByRole("button", { name: /check payment status/i });
    expect(screen.getByText(PENDING_RECOVERY.title)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /retry payment/i })).toBeNull();

    const before = syncCalls.count;
    fireEvent.click(button);
    await waitFor(() => expect(syncCalls.count).toBeGreaterThan(before));
    // No order, no attempt: the start server function was never called.
    expect(startCalls.count).toBe(0);
  });

  it("F. retry starts a new attempt only on an explicit press after a failure", async () => {
    syncResponse = { ok: true, result: "failed", paymentStatus: "rejected" };
    renderPanel({ returned: true });
    const retry = await screen.findByRole("button", { name: /retry payment/i });
    expect(startCalls.count).toBe(0);
    fireEvent.click(retry);
    await waitFor(() => expect(startCalls.count).toBe(1));
  });

  it("G. a stale failure cannot overwrite a freshly started attempt", () => {
    const fresh = state({
      paymentStatus: "rejected",
      ignoreStaleFailure: true,
      checkoutOpened: true,
    });
    expect(fresh.phase).not.toBe("failed");
    const settled = state({ paymentStatus: "rejected", syncedPaymentStatus: "rejected" });
    expect(settled.phase).toBe("failed");
  });
});

// ---------------------------------------------------------------------------
// H — both participant surfaces agree.

describe("Phase 7.7 — Registration Center and status page agree", () => {
  it("H. the status banner shows the same pending recovery state", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderBanner();
    await waitFor(() => expect(syncCalls.count).toBeGreaterThan(0));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PENDING_RECOVERY_AFTER_MS + 1_000);
    });

    expect(await screen.findByText(PENDING_RECOVERY.title)).toBeTruthy();
    expect(screen.getByText(PENDING_RECOVERY.description)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /retry payment/i })).toBeNull();

    const before = syncCalls.count;
    fireEvent.click(screen.getByRole("button", { name: /check payment status/i }));
    await waitFor(() => expect(syncCalls.count).toBeGreaterThan(before));
    expect(startCalls.count).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// I / J — regressions.

describe("Phase 7.7 — regressions", () => {
  it("I. manual qr_upi requirement rules are unchanged", () => {
    const manual = resolvePaymentRequirement({
      settings: { entryFee: 500, currency: "INR", provider: "qr_upi" },
      method: null,
    });
    expect(manual.required).toBe(true);
    expect(manual.ready).toBe(false);
    const gateway = resolvePaymentRequirement({
      settings: { entryFee: 500, currency: "INR", provider: "cashfree" },
      method: null,
    });
    expect(gateway).toMatchObject({ method: "gateway", requiresProofUpload: false });
  });

  it("J. organizer manual decisions stay unavailable for gateway payments", () => {
    expect(organizerDecisionsFor({ status: "submitted", method: "gateway" })).toHaveLength(0);
    expect(organizerDecisionsFor({ status: "approved", method: "gateway" })).toHaveLength(0);
    expect(organizerDecisionsFor({ status: "submitted", method: "upi_qr" }).length).toBeGreaterThan(
      0,
    );
  });
});
