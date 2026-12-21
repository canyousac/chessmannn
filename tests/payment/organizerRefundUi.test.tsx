// @vitest-environment jsdom
// Phase 8.5 — the organizer refund UI.
//
// These assert the REAL rendered DOM plus the exact calls the UI makes into the
// Phase 8.4 server workflow. Nothing here touches a provider, a database or a
// payment/registration status: the UI only reads the refund history, derives its
// summary from the Phase 8.1 domain, and asks the server to execute one refund.

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  formatRefundAmount,
  parseRefundAmountInput,
  refundActionView,
  refundTimelineLabel,
  type PaymentStatus,
  type RefundStatus,
} from "@/lib/payment";

/* -------------------------------------------------------------------------- */
/* Server boundary: mocked, never real                                         */
/* -------------------------------------------------------------------------- */

interface RefundRow {
  id: string;
  payment_id: string;
  provider: string;
  method: string;
  amount: string | number;
  currency: string;
  status: RefundStatus;
  reason: string;
  internal_note: string | null;
  provider_refund_id: string | null;
  provider_status: string | null;
  provider_idempotency_key: string;
  attempt: number;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}

let rows: RefundRow[] = [];
const requestCalls: unknown[] = [];
let requestImpl: (input: unknown) => Promise<unknown> = async (input) => {
  const data = input as { amount_minor: number; currency: string };
  return {
    refundId: "refund-new",
    paymentId: "pay-1",
    status: "succeeded" as RefundStatus,
    amountMinor: data.amount_minor,
    currency: data.currency,
    attempt: 1,
    provider: "cashfree",
    idempotencyKey: "cm_pay-1_r1",
    providerRefundId: "cfrefund_1",
    providerStatus: "SUCCESS",
    replayed: false,
    needsReconciliation: false,
    error: null,
  };
};

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) =>
    (fn as { __kind: string }).__kind === "list"
      ? async () => rows
      : async (payload: { data: unknown }) => {
          requestCalls.push(payload.data);
          return requestImpl(payload.data);
        },
}));

vi.mock("@/services/payment/refund.functions", () => ({
  listPaymentRefunds: { __kind: "list" },
  requestPaymentRefund: { __kind: "request" },
  reconcilePaymentRefund: { __kind: "reconcile" },
}));

vi.mock("sonner", () => ({
  toast: { success: () => undefined, error: () => undefined },
}));

const { PaymentRefundSection } =
  await import("@/components/payment/verification/PaymentRefundSection");

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

function refundRow(overrides: Partial<RefundRow> = {}): RefundRow {
  return {
    id: "refund-1",
    payment_id: "pay-1",
    provider: "cashfree",
    method: "gateway",
    amount: 500,
    currency: "INR",
    status: "succeeded",
    reason: "Tournament cancelled",
    internal_note: null,
    provider_refund_id: "cfrefund_1",
    provider_status: "SUCCESS",
    provider_idempotency_key: "cm_pay-1_r1",
    attempt: 1,
    decided_at: "2026-02-01T10:00:00.000Z",
    created_at: "2026-02-01T09:59:00.000Z",
    updated_at: "2026-02-01T10:00:00.000Z",
    ...overrides,
  };
}

function renderSection(overrides: Partial<React.ComponentProps<typeof PaymentRefundSection>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PaymentRefundSection
        paymentId="pay-1"
        amount={500}
        currency="INR"
        status={"approved" as PaymentStatus}
        provider="cashfree"
        method="gateway"
        authorized
        {...overrides}
      />
    </QueryClientProvider>,
  );
}

async function refundSection() {
  return await screen.findByRole("region", { name: /refunds/i });
}

beforeEach(() => {
  rows = [];
  requestCalls.length = 0;
  requestImpl = async (input) => {
    const data = input as { amount_minor: number; currency: string };
    return {
      refundId: "refund-new",
      paymentId: "pay-1",
      status: "succeeded" as RefundStatus,
      amountMinor: data.amount_minor,
      currency: data.currency,
      attempt: 1,
      provider: "cashfree",
      idempotencyKey: "cm_pay-1_r1",
      providerRefundId: "cfrefund_1",
      providerStatus: "SUCCESS",
      replayed: false,
      needsReconciliation: false,
      error: null,
    };
  };
});

afterEach(cleanup);

/* -------------------------------------------------------------------------- */
/* A. Money display and input parsing are exact                                */
/* -------------------------------------------------------------------------- */

describe("Phase 8.5 — money never goes through a float", () => {
  it("parses typed rupees into integer minor units", () => {
    expect(parseRefundAmountInput("500")).toEqual({ ok: true, minor: 50000 });
    expect(parseRefundAmountInput("500.05")).toEqual({ ok: true, minor: 50005 });
    expect(parseRefundAmountInput("0.1")).toEqual({ ok: true, minor: 10 });
    expect(parseRefundAmountInput("₹1,250.75")).toEqual({ ok: true, minor: 125075 });
  });

  it("refuses sub-paise, zero, negative and non-numeric amounts", () => {
    for (const bad of ["", "abc", "-5", "0", "0.00", "1.234"]) {
      expect(parseRefundAmountInput(bad).ok).toBe(false);
    }
  });

  it("formats minor units with both decimals", () => {
    expect(formatRefundAmount(50000, "INR")).toBe("₹500.00");
    expect(formatRefundAmount(50005, "inr")).toBe("₹500.05");
    expect(formatRefundAmount(50000, "usd")).toBe("USD 500.00");
  });
});

/* -------------------------------------------------------------------------- */
/* B. Eligibility mirrors the domain                                           */
/* -------------------------------------------------------------------------- */

describe("Phase 8.5 — eligibility is the domain's answer", () => {
  const gateway = {
    status: "approved" as PaymentStatus,
    provider: "cashfree" as const,
    method: "gateway" as const,
    amount: 50000,
    currency: "INR",
  };

  it("offers a refund only for an approved gateway payment with remaining balance", () => {
    expect(refundActionView(gateway, [], { authorized: true }).canRefund).toBe(true);
    expect(
      refundActionView({ ...gateway, status: "submitted" as PaymentStatus }, [], {
        authorized: true,
      }).state,
    ).toBe("not_approved");
    expect(refundActionView({ ...gateway, method: "qr_upi" }, [], { authorized: true }).state).toBe(
      "manual_payment",
    );
    expect(refundActionView(gateway, [], { authorized: false }).state).toBe("not_authorized");
    expect(
      refundActionView(gateway, [{ amount: 50000, status: "succeeded" }], { authorized: true })
        .state,
    ).toBe("fully_refunded");
    expect(
      refundActionView(gateway, [{ amount: 10000, status: "processing" }], { authorized: true })
        .state,
    ).toBe("in_flight");
  });
});

/* -------------------------------------------------------------------------- */
/* C. Rendered states                                                          */
/* -------------------------------------------------------------------------- */

describe("Phase 8.5 — rendered refund states", () => {
  it("A. approved gateway payment with no refunds offers a full refund", async () => {
    renderSection();
    const section = await refundSection();
    await waitFor(() => expect(within(section).getByText("No refunds")).toBeTruthy());
    expect(within(section).getByRole("button", { name: /refund payment/i })).toBeTruthy();
    expect(within(section).getAllByText("₹500.00").length).toBe(2);
    expect(within(section).getAllByText("₹0.00").length).toBe(2);
    expect(within(section).getByText("No refunds on this payment yet.")).toBeTruthy();
  });

  it("B. manual payment cannot be refunded through the provider", async () => {
    renderSection({ method: "qr_upi", provider: "manual" });
    const section = await refundSection();
    await waitFor(() =>
      expect(
        within(section).getByText(/collected manually, so the refund is arranged outside/i),
      ).toBeTruthy(),
    );
    expect(within(section).queryByRole("button", { name: /refund payment/i })).toBeNull();
  });

  it("C. an unverified gateway payment cannot be refunded", async () => {
    renderSection({ status: "submitted" as PaymentStatus });
    const section = await refundSection();
    await waitFor(() =>
      expect(within(section).getByText(/only a verified payment can be refunded/i)).toBeTruthy(),
    );
    expect(within(section).queryByRole("button", { name: /refund payment/i })).toBeNull();
  });

  it("D. a fully refunded payment offers no further refund", async () => {
    rows = [refundRow()];
    renderSection();
    const section = await refundSection();
    await waitFor(() => expect(within(section).getByText("Fully refunded")).toBeTruthy());
    expect(within(section).queryByRole("button", { name: /refund payment/i })).toBeNull();
    expect(within(section).getByText(/no refundable amount left/i)).toBeTruthy();
    expect(within(section).getByRole("list", { name: /refund history/i })).toBeTruthy();
    expect(within(section).getByText("Succeeded")).toBeTruthy();
  });

  it("E. a partial refund leaves the remaining balance refundable", async () => {
    rows = [refundRow({ amount: 300 })];
    renderSection();
    const section = await refundSection();
    await waitFor(() => expect(within(section).getByText("Partially refunded")).toBeTruthy());
    expect(within(section).getByText("₹200.00")).toBeTruthy();
    expect(within(section).getByRole("button", { name: /refund payment/i })).toBeTruthy();
  });

  it("F. an in-flight refund blocks a second request", async () => {
    rows = [refundRow({ status: "processing", decided_at: null })];
    renderSection();
    const section = await refundSection();
    await waitFor(() => expect(within(section).getByText("Refund pending")).toBeTruthy());
    expect(within(section).queryByRole("button", { name: /refund payment/i })).toBeNull();
    expect(within(section).getByText(/still in progress/i)).toBeTruthy();
    expect(within(section).getByText("Processing")).toBeTruthy();
  });

  it("G. an organizer without refund authority sees no refund action", async () => {
    renderSection({ authorized: false });
    const section = await refundSection();
    await waitFor(() =>
      expect(within(section).getByText(/only an organization owner or admin/i)).toBeTruthy(),
    );
    expect(within(section).queryByRole("button", { name: /refund payment/i })).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* D. The refund request                                                       */
/* -------------------------------------------------------------------------- */

async function openDialog() {
  const section = await refundSection();
  fireEvent.click(await within(section).findByRole("button", { name: /refund payment/i }));
  return await screen.findByRole("dialog");
}

describe("Phase 8.5 — requesting a refund", () => {
  it("submits the amount in integer minor units exactly once", async () => {
    renderSection();
    const dialog = await openDialog();
    expect((within(dialog).getByLabelText(/refund amount/i) as HTMLInputElement).value).toBe(
      "500.00",
    );
    fireEvent.change(within(dialog).getByLabelText(/reason \(required\)/i), {
      target: { value: "Tournament cancelled" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /confirm refund/i }));

    await waitFor(() => expect(requestCalls.length).toBe(1));
    expect(requestCalls[0]).toMatchObject({
      payment_id: "pay-1",
      amount_minor: 50000,
      currency: "INR",
      reason: "Tournament cancelled",
      internal_note: null,
    });
    await waitFor(() => expect(screen.getByText(/refund of ₹500\.00 completed/i)).toBeTruthy());
  });

  it("sends a partial amount as typed", async () => {
    renderSection();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/refund amount/i), {
      target: { value: "199.50" },
    });
    fireEvent.change(within(dialog).getByLabelText(/reason \(required\)/i), {
      target: { value: "Partial refund" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /confirm refund/i }));
    await waitFor(() => expect(requestCalls.length).toBe(1));
    expect(requestCalls[0]).toMatchObject({ amount_minor: 19950 });
  });

  it("a double click creates only one refund request", async () => {
    let release: (() => void) | null = null;
    requestImpl = async (input) => {
      const data = input as { amount_minor: number; currency: string };
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return {
        refundId: "refund-new",
        paymentId: "pay-1",
        status: "succeeded" as RefundStatus,
        amountMinor: data.amount_minor,
        currency: data.currency,
        attempt: 1,
        provider: "cashfree",
        idempotencyKey: "cm_pay-1_r1",
        providerRefundId: "cfrefund_1",
        providerStatus: "SUCCESS",
        replayed: false,
        needsReconciliation: false,
        error: null,
      };
    };

    renderSection();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/reason \(required\)/i), {
      target: { value: "Duplicate guard" },
    });
    const confirm = within(dialog).getByRole("button", { name: /confirm refund/i });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    await waitFor(() => expect(requestCalls.length).toBe(1));
    release?.();
    await waitFor(() => expect(requestCalls.length).toBe(1));
  });

  it("refuses an amount above the remaining refundable balance without calling the server", async () => {
    rows = [refundRow({ amount: 300 })];
    renderSection();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/refund amount/i), {
      target: { value: "400" },
    });
    fireEvent.change(within(dialog).getByLabelText(/reason \(required\)/i), {
      target: { value: "Too much" },
    });
    expect(within(dialog).getByRole("alert").textContent).toMatch(/more than the remaining/i);
    fireEvent.click(within(dialog).getByRole("button", { name: /confirm refund/i }));
    expect(requestCalls.length).toBe(0);
  });

  it("requires a reason before it will submit", async () => {
    renderSection();
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: /confirm refund/i }));
    expect(requestCalls.length).toBe(0);
    expect(
      (within(dialog).getByRole("button", { name: /confirm refund/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("shows the server failure message and keeps the dialog open", async () => {
    requestImpl = async () => {
      throw new Error("A refund on this payment is still in progress.");
    };
    renderSection();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/reason \(required\)/i), {
      target: { value: "Retry later" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /confirm refund/i }));
    await waitFor(() => expect(within(dialog).getByText(/still in progress/i)).toBeTruthy());
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("reports a provider-refused refund as failed", async () => {
    requestImpl = async (input) => {
      const data = input as { amount_minor: number; currency: string };
      return {
        refundId: "refund-new",
        paymentId: "pay-1",
        status: "failed" as RefundStatus,
        amountMinor: data.amount_minor,
        currency: data.currency,
        attempt: 1,
        provider: "cashfree",
        idempotencyKey: "cm_pay-1_r1",
        providerRefundId: null,
        providerStatus: "FAILED",
        replayed: false,
        needsReconciliation: false,
        error: { code: "REFUND_FAILED", message: "The payment provider refused this refund." },
      };
    };
    renderSection();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/reason \(required\)/i), {
      target: { value: "Provider refuses" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /confirm refund/i }));
    await waitFor(() =>
      expect(within(dialog).getByText(/provider refused this refund/i)).toBeTruthy(),
    );
  });

  it("reports an inconclusive provider answer as submitted, not completed", async () => {
    requestImpl = async (input) => {
      const data = input as { amount_minor: number; currency: string };
      return {
        refundId: "refund-new",
        paymentId: "pay-1",
        status: "processing" as RefundStatus,
        amountMinor: data.amount_minor,
        currency: data.currency,
        attempt: 1,
        provider: "cashfree",
        idempotencyKey: "cm_pay-1_r1",
        providerRefundId: null,
        providerStatus: null,
        replayed: false,
        needsReconciliation: true,
        error: null,
      };
    };
    renderSection();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/reason \(required\)/i), {
      target: { value: "Timeout" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /confirm refund/i }));
    await waitFor(() => expect(screen.getByText(/submitted/i)).toBeTruthy());
    expect(screen.queryByText(/completed\./i)).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* E. Timeline wording                                                         */
/* -------------------------------------------------------------------------- */

describe("Phase 8.5 — refund audit events read as refunds", () => {
  it("labels every refund event and leaves other events alone", () => {
    expect(refundTimelineLabel("refund_requested")).toBe("Refund requested");
    expect(refundTimelineLabel("refund_processing")).toBe("Refund processing");
    expect(refundTimelineLabel("refund_succeeded")).toBe("Refund completed");
    expect(refundTimelineLabel("refund_failed")).toBe("Refund failed");
    expect(refundTimelineLabel("refund_cancelled")).toBe("Refund cancelled");
    expect(refundTimelineLabel("payment_approved")).toBeNull();
    expect(refundTimelineLabel("gateway_confirmed")).toBeNull();
  });
});
