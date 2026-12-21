// Phase 3.6 — payment reporting and analytics engine tests (ADR-0028 §7).
//
// Pure engine coverage: summary, revenue, turnaround
// distribution, trend gap filling, CSV serialisation and the analytics widgets.
// No Supabase, no React. Regression assertions keep the Phase 3.1 state machine
// the single authority for their own rules.

import { describe, expect, it } from "vitest";

import {
  buildPaymentAnalytics,
  buildPaymentReport,
  buildPaymentSummaryReport,
  buildPaymentTrendReport,
  buildRevenueReport,
  buildTurnaroundReport,
  CONFIDENCE_HIGH_MIN,
  CONFIDENCE_REVIEW_MIN,
  EMPTY_PAYMENT_AGGREGATE,
  formatDuration,
  formatPaymentWidget,
  PAYMENT_REPORT_IDS,
  PAYMENT_STATUSES,
  paymentApprovalRate,
  paymentReportToCsv,
  reuploadRate,
  type PaymentAggregate,
} from "@/lib/payment";

const TODAY = "2026-08-04";

function aggregate(overrides: Partial<PaymentAggregate> = {}): PaymentAggregate {
  return {
    ...EMPTY_PAYMENT_AGGREGATE,
    entryFee: 500,
    currency: "INR",
    total: 100,
    statusCounts: { approved: 60, rejected: 10, pending_verification: 25, submitted: 5 },
    amountByStatus: { approved: 30000, rejected: 5000, pending_verification: 12500, submitted: 0 },
    reuploadRequested: 8,
    decided: 70,
    turnaround: { average: 7200, median: 3600, fastest: 60, slowest: 86_400 },
    trend: [
      {
        date: "2026-08-03",
        submitted: 12,
        approved: 8,
        rejected: 1,
        amount: 4000,
      },
      { date: TODAY, submitted: 20, approved: 15, rejected: 2, amount: 7500 },
    ],
    ...overrides,
  };
}

describe("payment summary report", () => {
  it("emits one line per status the payment machine knows", () => {
    const summary = buildPaymentSummaryReport(aggregate());
    expect(summary.lines.map((line) => line.status)).toEqual([...PAYMENT_STATUSES]);
  });

  it("shares sum to one across the status lines", () => {
    const summary = buildPaymentSummaryReport(aggregate());
    const total = summary.lines.reduce((sum, line) => sum + line.share, 0);
    expect(total).toBeCloseTo(1, 5);
  });

  it("reports re-upload requests separately from status counts", () => {
    const summary = buildPaymentSummaryReport(aggregate());
    // A re-upload returns the payment to `submitted`; counting it as a fifth
    // status would break the totals.
    expect(summary.reuploadRequested).toBe(8);
    expect(summary.lines.reduce((sum, line) => sum + line.count, 0)).toBe(summary.total);
  });

  it("never divides by zero on an empty tournament", () => {
    const summary = buildPaymentSummaryReport(EMPTY_PAYMENT_AGGREGATE);
    expect(summary.total).toBe(0);
    expect(summary.lines.every((line) => line.share === 0)).toBe(true);
  });
});

describe("revenue report", () => {
  it("counts only approved money as collected", () => {
    const revenue = buildRevenueReport(aggregate());
    expect(revenue.collected).toBe(30000);
    expect(revenue.pending).toBe(12500);
    expect(revenue.rejected).toBe(5000);
  });

  it("derives expectation from the entry fee and payment count", () => {
    const revenue = buildRevenueReport(aggregate());
    expect(revenue.expected).toBe(50000);
    expect(revenue.collectionRate).toBeCloseTo(0.6, 5);
  });

  it("reports no collection rate for a free tournament", () => {
    const revenue = buildRevenueReport(aggregate({ entryFee: 0 }));
    expect(revenue.expected).toBe(0);
    expect(revenue.collectionRate).toBeNull();
  });

  it("clamps the collection rate at 100% when overpaid", () => {
    const revenue = buildRevenueReport(
      aggregate({ total: 10, amountByStatus: { approved: 999_999 } }),
    );
    expect(revenue.collectionRate).toBe(1);
  });

  it("counts outstanding payments as everything not approved", () => {
    const revenue = buildRevenueReport(aggregate());
    expect(revenue.paidCount).toBe(60);
    expect(revenue.outstandingCount).toBe(40);
  });
});

describe("turnaround report", () => {
  it("passes the SQL percentiles through unchanged", () => {
    const turnaround = buildTurnaroundReport(aggregate());
    expect(turnaround.average).toBe(7200);
    expect(turnaround.median).toBe(3600);
  });

  it("treats submitted and pending_verification as still waiting", () => {
    const turnaround = buildTurnaroundReport(aggregate());
    expect(turnaround.pending).toBe(30);
    expect(turnaround.completion).toBeCloseTo(0.7, 5);
  });

  it("has no turnaround before any decision", () => {
    const turnaround = buildTurnaroundReport(EMPTY_PAYMENT_AGGREGATE);
    expect(turnaround.average).toBeNull();
    expect(turnaround.completion).toBe(0);
  });
});

describe("formatDuration", () => {
  it("scales units without a locale library", () => {
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(600)).toBe("10m");
    expect(formatDuration(7200)).toBe("2h");
    expect(formatDuration(172_800)).toBe("2d");
  });

  it("renders an em dash for missing or negative values", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(-1)).toBe("—");
  });
});

describe("payment trend", () => {
  it("fills gap days so the series has one row per calendar day", () => {
    const trend = buildPaymentTrendReport(aggregate(), { days: 7, today: TODAY });
    expect(trend.points).toHaveLength(7);
    expect(trend.points[trend.points.length - 1]?.date).toBe(TODAY);
    expect(trend.points[0]?.submitted).toBe(0);
  });

  it("totals only the window it rendered", () => {
    const trend = buildPaymentTrendReport(aggregate(), { days: 7, today: TODAY });
    expect(trend.submittedTotal).toBe(32);
    expect(trend.approvedTotal).toBe(23);
    expect(trend.amountTotal).toBe(11500);
  });

  it("names the busiest day", () => {
    const trend = buildPaymentTrendReport(aggregate(), { days: 7, today: TODAY });
    expect(trend.peak?.date).toBe(TODAY);
  });

  it("has no peak when nothing was submitted", () => {
    const trend = buildPaymentTrendReport(EMPTY_PAYMENT_AGGREGATE, { days: 3, today: TODAY });
    expect(trend.peak).toBeNull();
    expect(trend.points).toHaveLength(3);
  });
});

describe("analytics widgets", () => {
  it("rates approval against decided payments only", () => {
    // The engine rounds rates to 4 decimals so CSV and widget output stay stable.
    expect(paymentApprovalRate(aggregate())).toBeCloseTo(60 / 70, 3);
  });

  it("has no approval rate before any decision", () => {
    expect(paymentApprovalRate(EMPTY_PAYMENT_AGGREGATE)).toBeNull();
  });

  it("computes the re-upload rate over all payments", () => {
    expect(reuploadRate(aggregate())).toBeCloseTo(0.08, 5);
    expect(reuploadRate(EMPTY_PAYMENT_AGGREGATE)).toBeNull();
  });

  it("exposes exactly the six Phase 3.6 widgets", () => {
    const analytics = buildPaymentAnalytics(aggregate(), { days: 7, today: TODAY });
    expect(analytics.widgets.map((widget) => widget.id)).toEqual([
      "payments_received",
      "payments_pending",
      "approval_rate",
      "average_verification_time",
      "revenue_collected",
      "reupload_rate",
    ]);
  });

  it("agrees with the report beside it", () => {
    const source = aggregate();
    const report = buildPaymentReport(source, { days: 7, today: TODAY });
    const analytics = buildPaymentAnalytics(source, { days: 7, today: TODAY });
    const revenueWidget = analytics.widgets.find((widget) => widget.id === "revenue_collected");
    expect(revenueWidget?.value).toBe(report.revenue.collected);
    const pendingWidget = analytics.widgets.find((widget) => widget.id === "payments_pending");
    expect(pendingWidget?.value).toBe(report.turnaround.pending);
  });

  it("formats each widget kind for display", () => {
    const analytics = buildPaymentAnalytics(aggregate(), { days: 7, today: TODAY });
    const byId = new Map(analytics.widgets.map((widget) => [widget.id, widget]));
    expect(formatPaymentWidget(byId.get("payments_received")!)).toBe("100");
    expect(formatPaymentWidget(byId.get("approval_rate")!)).toBe("86%");
    expect(formatPaymentWidget(byId.get("average_verification_time")!)).toBe("2h");
    expect(formatPaymentWidget(byId.get("revenue_collected")!)).toBe("₹30000");
  });

  it("renders an em dash for inapplicable metrics", () => {
    const analytics = buildPaymentAnalytics(EMPTY_PAYMENT_AGGREGATE, { days: 7, today: TODAY });
    const approval = analytics.widgets.find((widget) => widget.id === "approval_rate");
    expect(formatPaymentWidget(approval!)).toBe("—");
  });
});

describe("CSV export", () => {
  const report = buildPaymentReport(aggregate(), { days: 7, today: TODAY });

  it("serialises every report section", () => {
    for (const id of PAYMENT_REPORT_IDS) {
      const csv = paymentReportToCsv(report, id);
      expect(csv.length).toBeGreaterThan(0);
      expect(csv.split("\r\n").length).toBeGreaterThan(1);
    }
  });

  it("is deterministic", () => {
    expect(paymentReportToCsv(report, "summary")).toBe(paymentReportToCsv(report, "summary"));
  });

  it("keeps the summary total and re-upload rows out of the status lines", () => {
    const rows = paymentReportToCsv(report, "summary").split("\r\n");
    expect(rows[0]).toBe("status,label,count,amount,share");
    expect(rows[rows.length - 1]?.startsWith("total,")).toBe(true);
  });

  it("emits one trend row per rendered day", () => {
    const rows = paymentReportToCsv(report, "trend").split("\r\n");
    expect(rows).toHaveLength(8); // header + 7 days
  });
});
