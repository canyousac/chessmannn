// Phase 8.1 — pure refund domain tests. No database, no Cashfree, no UI.
import { describe, expect, it } from "vitest";

import {
  ALL_REFUND_TRANSITIONS,
  PAYMENT_STATUSES,
  REFUND_STATUSES,
  TERMINAL_REFUND_STATUSES,
  allowedRefundTransitions,
  buildRefundIdempotencyKey,
  canRequestRefund,
  canTransitionRefundStatus,
  evaluateRefundRequest,
  evaluateRefundRetry,
  evaluateRefundTransition,
  isCashfreeRefundablePayment,
  isGatewayRefundablePayment,
  isManualPayment,
  isRefundIdempotencyKey,
  isRefundStatus,
  isTerminalRefundStatus,
  nextRefundAttempt,
  paymentStatusAfterRefund,
  refundChannelFor,
  registrationStatusAfterRefund,
  remainingRefundableAmount,
  summarizeRefunds,
  transitionRefundStatus,
  type PaymentRefund,
  type RefundStatus,
  type RefundablePaymentFacts,
} from "@/lib/payment";

const RUPEE = 100; // paise per rupee

const cashfreePayment: RefundablePaymentFacts = {
  status: "approved",
  provider: "cashfree",
  method: "gateway",
  amount: 500 * RUPEE,
  currency: "INR",
};

const manualPayment: RefundablePaymentFacts = {
  status: "approved",
  provider: "qr_upi",
  method: "upi_qr",
  amount: 500 * RUPEE,
  currency: "INR",
};

function refund(
  amount: number,
  status: RefundStatus,
  attempt = 1,
): Pick<PaymentRefund, "amount" | "status" | "attempt"> {
  return { amount, status, attempt };
}

describe("Phase 8.1 — refund state machine", () => {
  it("exposes exactly the approved statuses", () => {
    expect([...REFUND_STATUSES]).toEqual([
      "requested",
      "processing",
      "succeeded",
      "failed",
      "cancelled",
    ]);
    expect([...TERMINAL_REFUND_STATUSES]).toEqual(["succeeded", "failed", "cancelled"]);
    expect(isRefundStatus("processing")).toBe(true);
    expect(isRefundStatus("refunded")).toBe(false);
  });

  it("allows only the four approved transitions", () => {
    expect(canTransitionRefundStatus("requested", "processing")).toBe(true);
    expect(canTransitionRefundStatus("requested", "cancelled")).toBe(true);
    expect(canTransitionRefundStatus("processing", "succeeded")).toBe(true);
    expect(canTransitionRefundStatus("processing", "failed")).toBe(true);
    expect(ALL_REFUND_TRANSITIONS).toHaveLength(4);
  });

  it("rejects every shortcut and reopening", () => {
    for (const [from, to] of [
      ["requested", "succeeded"],
      ["requested", "failed"],
      ["processing", "cancelled"],
      ["processing", "requested"],
      ["succeeded", "processing"],
      ["failed", "processing"],
      ["failed", "requested"],
      ["cancelled", "processing"],
      ["succeeded", "failed"],
    ] as const) {
      expect(canTransitionRefundStatus(from, to)).toBe(false);
    }
  });

  it("keeps terminal rows terminal and points retries at a new attempt", () => {
    for (const status of TERMINAL_REFUND_STATUSES) {
      expect(isTerminalRefundStatus(status)).toBe(true);
      expect(allowedRefundTransitions(status)).toHaveLength(0);
    }
    const result = evaluateRefundTransition("failed", "processing");
    expect(result.allowed).toBe(false);
    expect(result.status).toBe("failed");
    expect(result.message).toMatch(/new refund attempt/i);
  });

  it("transitionRefundStatus is pure and returns the resulting status", () => {
    const ok = transitionRefundStatus("processing", "succeeded", "provider_succeeded");
    expect(ok.allowed).toBe(true);
    expect(ok.status).toBe("succeeded");
    expect(ok.transition?.actor).toBe("provider");

    const wrongReason = transitionRefundStatus("requested", "processing", "cancel");
    expect(wrongReason.allowed).toBe(false);
  });
});

describe("Phase 8.1 — payment eligibility", () => {
  it("allows an approved Cashfree gateway payment", () => {
    const decision = evaluateRefundRequest({
      payment: cashfreePayment,
      amount: 100 * RUPEE,
      currency: "INR",
    });
    expect(decision.allowed).toBe(true);
  });

  it("rejects every non-approved payment status", () => {
    for (const status of PAYMENT_STATUSES.filter((value) => value !== "approved")) {
      const decision = evaluateRefundRequest({
        payment: { ...cashfreePayment, status },
        amount: 100 * RUPEE,
        currency: "INR",
      });
      expect(decision.allowed).toBe(false);
      if (!decision.allowed) expect(decision.reason).toBe("PAYMENT_NOT_APPROVED");
    }
  });

  it("rejects a zero-amount payment as not refundable", () => {
    const decision = evaluateRefundRequest({
      payment: { ...cashfreePayment, amount: 0 },
      amount: 100,
      currency: "INR",
    });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.reason).toBe("PAYMENT_NOT_REFUNDABLE");
  });
});

describe("Phase 8.1 — provider isolation (Manual UPI/QR safety)", () => {
  it("classifies manual and gateway payments apart", () => {
    expect(isManualPayment(manualPayment)).toBe(true);
    expect(isManualPayment(cashfreePayment)).toBe(false);
    expect(isGatewayRefundablePayment(cashfreePayment)).toBe(true);
    expect(isGatewayRefundablePayment(manualPayment)).toBe(false);
    expect(isCashfreeRefundablePayment(cashfreePayment)).toBe(true);
    expect(isCashfreeRefundablePayment(manualPayment)).toBe(false);
  });

  it("never routes a manual payment through the gateway channel", () => {
    expect(refundChannelFor(manualPayment)).toBe("manual_record");
    expect(refundChannelFor(cashfreePayment)).toBe("gateway");

    const decision = evaluateRefundRequest({
      payment: manualPayment,
      amount: 100 * RUPEE,
      currency: "INR",
      channel: "gateway",
    });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.reason).toBe("MANUAL_PAYMENT");
  });

  it("never treats an unapproved gateway payment as Cashfree-refundable", () => {
    expect(isCashfreeRefundablePayment({ ...cashfreePayment, status: "submitted" })).toBe(false);
    expect(isCashfreeRefundablePayment({ ...cashfreePayment, provider: "razorpay" })).toBe(false);
  });

  it("allows a manual refund to be recorded on the manual channel", () => {
    const decision = evaluateRefundRequest({
      payment: manualPayment,
      amount: 100 * RUPEE,
      currency: "INR",
    });
    expect(decision.allowed).toBe(true);
    if (decision.allowed) expect(decision.channel).toBe("manual_record");
  });
});

describe("Phase 8.1 — amount validation", () => {
  it("accepts an exact full refund", () => {
    const decision = evaluateRefundRequest({
      payment: cashfreePayment,
      amount: 500 * RUPEE,
      currency: "INR",
    });
    expect(decision.allowed).toBe(true);
  });

  it("walks the ₹500 partial refund sequence and rejects the overflow", () => {
    const history: Pick<PaymentRefund, "amount" | "status">[] = [];
    expect(remainingRefundableAmount(cashfreePayment, history)).toBe(500 * RUPEE);

    history.push(refund(200 * RUPEE, "succeeded"));
    expect(remainingRefundableAmount(cashfreePayment, history)).toBe(300 * RUPEE);

    history.push(refund(200 * RUPEE, "succeeded"));
    expect(remainingRefundableAmount(cashfreePayment, history)).toBe(100 * RUPEE);

    history.push(refund(100 * RUPEE, "succeeded"));
    expect(remainingRefundableAmount(cashfreePayment, history)).toBe(0);

    const overflow = evaluateRefundRequest({
      payment: cashfreePayment,
      refunds: history,
      amount: 1 * RUPEE,
      currency: "INR",
    });
    expect(overflow.allowed).toBe(false);
    if (!overflow.allowed) expect(overflow.reason).toBe("PAYMENT_NOT_REFUNDABLE");
  });

  it("rejects an amount above the remaining refundable amount", () => {
    const decision = evaluateRefundRequest({
      payment: cashfreePayment,
      refunds: [refund(200 * RUPEE, "succeeded")],
      amount: 301 * RUPEE,
      currency: "INR",
    });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.reason).toBe("AMOUNT_EXCEEDS_REMAINING");
  });

  it("rejects zero, negative, fractional and unsafe amounts", () => {
    for (const amount of [0, -1, -500 * RUPEE, 12.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const decision = evaluateRefundRequest({
        payment: cashfreePayment,
        amount,
        currency: "INR",
      });
      expect(decision.allowed).toBe(false);
      if (!decision.allowed) expect(decision.reason).toBe("INVALID_AMOUNT");
    }
  });

  it("rejects a currency mismatch and tolerates casing/whitespace", () => {
    const mismatch = evaluateRefundRequest({
      payment: cashfreePayment,
      amount: 100 * RUPEE,
      currency: "USD",
    });
    expect(mismatch.allowed).toBe(false);
    if (!mismatch.allowed) expect(mismatch.reason).toBe("CURRENCY_MISMATCH");

    const lenient = evaluateRefundRequest({
      payment: cashfreePayment,
      amount: 100 * RUPEE,
      currency: " inr ",
    });
    expect(lenient.allowed).toBe(true);
    if (lenient.allowed) expect(lenient.currency).toBe("INR");
  });

  it("canRequestRefund reflects the remaining amount", () => {
    expect(canRequestRefund(cashfreePayment)).toBe(true);
    expect(canRequestRefund(cashfreePayment, [refund(500 * RUPEE, "succeeded")])).toBe(false);
    expect(canRequestRefund({ ...cashfreePayment, status: "rejected" })).toBe(false);
  });
});

describe("Phase 8.1 — refund summary", () => {
  it("reports none with no refunds", () => {
    const summary = summarizeRefunds(cashfreePayment, []);
    expect(summary.category).toBe("none");
    expect(summary.successfulRefundAmount).toBe(0);
    expect(summary.inFlightRefundAmount).toBe(0);
    expect(summary.remainingRefundableAmount).toBe(500 * RUPEE);
    expect(summary.originalAmount).toBe(500 * RUPEE);
    expect(summary.currency).toBe("INR");
  });

  it("reports partial, full and pending", () => {
    expect(summarizeRefunds(cashfreePayment, [refund(200 * RUPEE, "succeeded")]).category).toBe(
      "partial",
    );
    expect(summarizeRefunds(cashfreePayment, [refund(500 * RUPEE, "succeeded")]).category).toBe(
      "full",
    );
    expect(summarizeRefunds(cashfreePayment, [refund(200 * RUPEE, "processing")]).category).toBe(
      "pending",
    );
    expect(summarizeRefunds(cashfreePayment, [refund(200 * RUPEE, "requested")]).category).toBe(
      "pending",
    );
  });

  it("releases failed and cancelled allocations", () => {
    const summary = summarizeRefunds(cashfreePayment, [
      refund(200 * RUPEE, "failed"),
      refund(300 * RUPEE, "cancelled"),
    ]);
    expect(summary.category).toBe("none");
    expect(summary.remainingRefundableAmount).toBe(500 * RUPEE);
    expect(summary.counts.failed).toBe(1);
    expect(summary.counts.cancelled).toBe(1);
  });

  it("counts in-flight refunds against the remaining amount (₹1000 case)", () => {
    const payment: RefundablePaymentFacts = { ...cashfreePayment, amount: 1000 * RUPEE };
    const summary = summarizeRefunds(payment, [
      refund(200 * RUPEE, "succeeded"),
      refund(300 * RUPEE, "processing"),
    ]);
    expect(summary.successfulRefundAmount).toBe(200 * RUPEE);
    expect(summary.inFlightRefundAmount).toBe(300 * RUPEE);
    expect(summary.remainingRefundableAmount).toBe(500 * RUPEE);
    expect(summary.category).toBe("pending");
  });

  it("prevents concurrent over-allocation via in-flight amounts", () => {
    const payment: RefundablePaymentFacts = { ...cashfreePayment, amount: 1000 * RUPEE };
    const history = [
      refund(200 * RUPEE, "succeeded"),
      refund(300 * RUPEE, "succeeded"),
      refund(100 * RUPEE, "processing"),
    ];
    expect(remainingRefundableAmount(payment, history)).toBe(400 * RUPEE);

    const overflow = evaluateRefundRequest({
      payment,
      refunds: history,
      amount: 401 * RUPEE,
      currency: "INR",
    });
    expect(overflow.allowed).toBe(false);
    if (!overflow.allowed) expect(overflow.reason).toBe("AMOUNT_EXCEEDS_REMAINING");

    const exact = evaluateRefundRequest({
      payment,
      refunds: history,
      amount: 400 * RUPEE,
      currency: "INR",
    });
    expect(exact.allowed).toBe(true);
  });

  it("never reports a negative remaining amount", () => {
    const summary = summarizeRefunds(cashfreePayment, [refund(900 * RUPEE, "succeeded")]);
    expect(summary.remainingRefundableAmount).toBe(0);
    expect(summary.category).toBe("full");
  });
});

describe("Phase 8.1 — idempotency", () => {
  it("builds a deterministic key per payment and attempt", () => {
    expect(buildRefundIdempotencyKey("pay-123", 1)).toBe("cm_pay-123_r1");
    expect(buildRefundIdempotencyKey("pay-123", 1)).toBe(buildRefundIdempotencyKey("pay-123", 1));
    expect(buildRefundIdempotencyKey("pay-123", 2)).not.toBe(
      buildRefundIdempotencyKey("pay-123", 1),
    );
    expect(buildRefundIdempotencyKey("pay-999", 1)).not.toBe(
      buildRefundIdempotencyKey("pay-123", 1),
    );
  });

  it("refuses to build a key without a payment id or a positive attempt", () => {
    expect(() => buildRefundIdempotencyKey("  ", 1)).toThrow();
    expect(() => buildRefundIdempotencyKey("pay-123", 0)).toThrow();
    expect(() => buildRefundIdempotencyKey("pay-123", -1)).toThrow();
    expect(() => buildRefundIdempotencyKey("pay-123", 1.5)).toThrow();
  });

  it("validates key shape", () => {
    expect(isRefundIdempotencyKey("cm_pay-123_r1")).toBe(true);
    expect(isRefundIdempotencyKey("cm_pay-123_r0")).toBe(false);
    expect(isRefundIdempotencyKey("pay-123_r1")).toBe(false);
    expect(isRefundIdempotencyKey(42)).toBe(false);
  });

  it("assigns the next attempt number", () => {
    expect(nextRefundAttempt([])).toBe(1);
    expect(nextRefundAttempt([refund(1, "failed", 1)])).toBe(2);
    expect(nextRefundAttempt([refund(1, "failed", 1), refund(1, "succeeded", 3)])).toBe(4);
  });

  it("retries a failed refund under a new attempt and key", () => {
    const history = [refund(200 * RUPEE, "failed", 1)];
    const retry = evaluateRefundRetry(history);
    expect(retry.allowed).toBe(true);
    if (retry.allowed) {
      expect(retry.attempt).toBe(2);
      expect(buildRefundIdempotencyKey("pay-1", retry.attempt)).toBe("cm_pay-1_r2");
    }
  });

  it("blocks a retry while an attempt is still in flight (lost response)", () => {
    for (const status of ["requested", "processing"] as const) {
      const retry = evaluateRefundRetry([refund(200 * RUPEE, status, 1)]);
      expect(retry.allowed).toBe(false);
      if (!retry.allowed) expect(retry.reason).toBe("REFUND_IN_FLIGHT");
    }
  });
});

describe("Phase 8.1 — payment and registration independence", () => {
  it("leaves the payment status untouched", () => {
    for (const status of PAYMENT_STATUSES) {
      expect(paymentStatusAfterRefund(status)).toBe(status);
    }
  });

  it("leaves the registration status untouched after a successful full refund", () => {
    const summary = summarizeRefunds(cashfreePayment, [refund(500 * RUPEE, "succeeded")]);
    expect(summary.category).toBe("full");
    expect(registrationStatusAfterRefund("approved")).toBe("approved");
    expect(registrationStatusAfterRefund("checked_in")).toBe("checked_in");
    expect(paymentStatusAfterRefund(cashfreePayment.status)).toBe("approved");
  });
});
