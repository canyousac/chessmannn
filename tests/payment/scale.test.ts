// Phase 3.6 — payment scale and stress tests (ADR-0030).
//
// The claim under test is architectural: reporting cost is bounded by the
// aggregate shape, not by the number of payments. `organizer_payment_report`
// returns a fixed-size payload — four status counts,
// four turnaround percentiles and one row per day — so a tournament with
// 10,000 submissions costs the browser exactly what 10 costs it.
//
// These tests therefore drive the engines with 10k-scale numbers and assert
// on payload size and correctness, not on wall-clock timings, which are too
// machine-dependent to gate CI on.

import { describe, expect, it } from "vitest";

import {
  buildPaymentAnalytics,
  buildPaymentReport,
  EMPTY_PAYMENT_AGGREGATE,
  paymentReportToCsv,
  PAYMENT_REPORT_IDS,
  type PaymentAggregate,
} from "@/lib/payment";
import {
  normalizeVerificationQuery,
  VERIFICATION_MAX_PAGE_SIZE,
  VERIFICATION_PAGE_SIZE,
} from "@/lib/payment";

const TODAY = "2026-08-04";
const TOTAL = 10_000;

function dayBefore(date: string, offset: number): string {
  const base = new Date(`${date}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() - offset);
  return base.toISOString().slice(0, 10);
}

/** A 10,000-payment tournament spread over 90 days. */
function largeAggregate(): PaymentAggregate {
  const days = 90;
  const perDay = TOTAL / days;
  return {
    ...EMPTY_PAYMENT_AGGREGATE,
    entryFee: 500,
    currency: "INR",
    total: TOTAL,
    statusCounts: {
      approved: 6000,
      rejected: 1000,
      pending_verification: 2500,
      submitted: 500,
    },
    amountByStatus: {
      approved: 3_000_000,
      rejected: 500_000,
      pending_verification: 1_250_000,
      submitted: 250_000,
    },
    reuploadRequested: 900,
    decided: 7000,
    turnaround: { average: 9000, median: 4200, fastest: 30, slowest: 604_800 },
    trend: Array.from({ length: days }, (_, index) => ({
      date: dayBefore(TODAY, days - 1 - index),
      submitted: Math.round(perDay),
      approved: Math.round(perDay * 0.6),
      rejected: Math.round(perDay * 0.1),
      amount: Math.round(perDay * 0.6) * 500,
    })),
  };
}

describe("reporting at 10,000 payments", () => {
  const source = largeAggregate();

  it("keeps the summary at one line per status regardless of volume", () => {
    const report = buildPaymentReport(source, { days: 90, today: TODAY });
    expect(report.summary.total).toBe(TOTAL);
    expect(report.summary.lines).toHaveLength(4);
  });

  it("keeps the trend bounded by the requested window, not the payment count", () => {
    for (const days of [7, 30, 90]) {
      const report = buildPaymentReport(source, { days, today: TODAY });
      expect(report.trend.points).toHaveLength(days);
    }
  });

  it("keeps the analytics widget count fixed", () => {
    const analytics = buildPaymentAnalytics(source, { days: 14, today: TODAY });
    expect(analytics.widgets).toHaveLength(6);
    expect(analytics.perDay).toHaveLength(14);
  });

  it("totals revenue without losing precision at scale", () => {
    const report = buildPaymentReport(source, { days: 90, today: TODAY });
    expect(report.revenue.collected).toBe(3_000_000);
    expect(report.revenue.expected).toBe(TOTAL * 500);
    expect(report.revenue.collectionRate).toBeCloseTo(0.6, 4);
  });

  it("produces CSVs whose row count tracks the report, not the payment count", () => {
    const report = buildPaymentReport(source, { days: 90, today: TODAY });
    for (const id of PAYMENT_REPORT_IDS) {
      const rows = paymentReportToCsv(report, id).split("\r\n");
      // Largest section is the trend: 90 days + header. Nothing is per-payment.
      expect(rows.length).toBeLessThanOrEqual(92);
    }
  });

  it("stays fast enough that reporting is never the bottleneck", () => {
    const started = performance.now();
    for (let i = 0; i < 50; i += 1) {
      buildPaymentReport(source, { days: 90, today: TODAY });
      buildPaymentAnalytics(source, { days: 14, today: TODAY });
    }
    // Generous ceiling: this guards against an accidental O(payments) loop
    // creeping in, not against millisecond drift.
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("inbox pagination at scale", () => {
  it("never lets a caller request an unbounded page", () => {
    const query = normalizeVerificationQuery({ pageSize: 10_000 });
    expect(query.pageSize).toBe(VERIFICATION_MAX_PAGE_SIZE);
    expect(VERIFICATION_MAX_PAGE_SIZE).toBeLessThanOrEqual(100);
  });

  it("defaults to a page small enough to render on a phone", () => {
    const query = normalizeVerificationQuery({});
    expect(query.pageSize).toBe(VERIFICATION_PAGE_SIZE);
    expect(VERIFICATION_PAGE_SIZE).toBeLessThanOrEqual(50);
  });

  it("walks a 10,000-row inbox in bounded pages", () => {
    const pageSize = normalizeVerificationQuery({}).pageSize;
    const pages = Math.ceil(TOTAL / pageSize);
    let seen = 0;
    for (let page = 0; page < pages; page += 1) {
      const query = normalizeVerificationQuery({ offset: page * pageSize });
      expect(query.pageSize).toBeLessThanOrEqual(VERIFICATION_MAX_PAGE_SIZE);
      seen += Math.min(pageSize, TOTAL - query.offset);
    }
    expect(seen).toBe(TOTAL);
  });

  it("rejects a negative offset instead of wrapping the range", () => {
    expect(normalizeVerificationQuery({ offset: -50 }).offset).toBe(0);
  });
});
