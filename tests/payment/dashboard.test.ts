// Payments dashboard — pure engine tests.
//
// The overview maths (buckets, totals, percent change, trend gap-filling and
// method grouping) is verified here without a database, because every KPI
// card, chart and list on the Payments page derives from these functions.

import { describe, expect, it } from "vitest";

import {
  buildDashboardTrend,
  computeTotals,
  groupAmountsByMethod,
  paymentBucket,
  percentChange,
  type DashboardPaymentRow,
  type DashboardRefundRow,
} from "@/lib/payment/dashboard";

function payment(overrides: Partial<DashboardPaymentRow>): DashboardPaymentRow {
  return {
    status: "approved",
    amount: 100,
    submittedAt: "2026-03-10T10:00:00Z",
    tournamentId: "t1",
    method: "upi_qr",
    provider: "qr_upi",
    ...overrides,
  };
}

function refund(overrides: Partial<DashboardRefundRow>): DashboardRefundRow {
  return {
    status: "succeeded",
    amount: 50,
    createdAt: "2026-03-10T12:00:00Z",
    tournamentId: "t1",
    ...overrides,
  };
}

describe("paymentBucket", () => {
  it("maps domain statuses onto the three dashboard buckets", () => {
    expect(paymentBucket("approved")).toBe("paid");
    expect(paymentBucket("submitted")).toBe("pending");
    expect(paymentBucket("pending_verification")).toBe("pending");
    expect(paymentBucket("rejected")).toBe("failed");
  });
});

describe("computeTotals", () => {
  it("counts only approved money as collected", () => {
    const totals = computeTotals(
      [
        payment({ status: "approved", amount: 800 }),
        payment({ status: "pending_verification", amount: 800 }),
        payment({ status: "rejected", amount: 800 }),
      ],
      [],
    );
    expect(totals.collected).toBe(800);
    expect(totals.paidCount).toBe(1);
    expect(totals.pendingCount).toBe(1);
    expect(totals.failedCount).toBe(1);
  });

  it("counts only succeeded refunds and derives net", () => {
    const totals = computeTotals(
      [payment({ amount: 1000 })],
      [refund({ amount: 200 }), refund({ status: "processing", amount: 300 })],
    );
    expect(totals.refunded).toBe(200);
    expect(totals.net).toBe(800);
  });

  it("returns the frozen empty totals for empty input", () => {
    const totals = computeTotals([], []);
    expect(totals).toEqual({
      collected: 0,
      refunded: 0,
      net: 0,
      paidCount: 0,
      pendingCount: 0,
      failedCount: 0,
    });
  });
});

describe("percentChange", () => {
  it("computes one-decimal percent change", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(80, 100)).toBe(-20);
    expect(percentChange(100, 100)).toBe(0);
  });

  it("returns null when there is no comparable previous value", () => {
    expect(percentChange(100, 0)).toBeNull();
    expect(percentChange(0, 0)).toBe(0);
  });
});

describe("buildDashboardTrend", () => {
  it("fills gap days and buckets payments and refunds by UTC day", () => {
    const trend = buildDashboardTrend(
      [
        payment({ amount: 500, submittedAt: "2026-03-10T09:00:00Z" }),
        payment({ amount: 300, submittedAt: "2026-03-12T09:00:00Z" }),
        payment({ status: "rejected", amount: 900, submittedAt: "2026-03-12T09:00:00Z" }),
      ],
      [refund({ amount: 100, createdAt: "2026-03-11T09:00:00Z" })],
      { days: 4, today: "2026-03-12" },
    );
    expect(trend.map((point) => point.date)).toEqual([
      "2026-03-09",
      "2026-03-10",
      "2026-03-11",
      "2026-03-12",
    ]);
    expect(trend.map((point) => point.collected)).toEqual([0, 500, 0, 300]);
    expect(trend.map((point) => point.refunded)).toEqual([0, 0, 100, 0]);
  });
});

describe("groupAmountsByMethod", () => {
  it("groups approved money by label, largest first, with shares", () => {
    const methods = groupAmountsByMethod(
      [
        payment({ amount: 600, method: "upi_qr" }),
        payment({ amount: 200, method: "gateway" }),
        payment({ amount: 200, method: "upi_qr" }),
        payment({ status: "rejected", amount: 5000, method: "gateway" }),
      ],
      (row) => (row.method === "gateway" ? "Gateway" : "UPI QR"),
    );
    expect(methods).toHaveLength(2);
    expect(methods[0]).toMatchObject({ label: "UPI QR", amount: 800, count: 2, share: 0.8 });
    expect(methods[1]).toMatchObject({ label: "Gateway", amount: 200, count: 1, share: 0.2 });
  });
});
