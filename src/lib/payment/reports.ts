// Phase 3.6 — payment reporting (pure engine, ADR-0028 §7).
//
// Pure TypeScript: no React, no Supabase, no server functions. Reports are
// derived on read from a single SQL aggregate (`organizer_payment_report`);
// nothing is stored and the payment table is never loaded to produce them.
//
// Nothing here re-implements an earlier rule:
//   payment statuses   → src/lib/payment/status.ts
//   money formatting   → src/lib/payment/settings.ts
//   CSV escaping       → src/lib/export/csv.ts
// A report can therefore never disagree with the inbox beside it.

import { toCsv } from "@/lib/export/csv";

import { formatPaymentAmount } from "./settings";
import { PAYMENT_STATUSES, PAYMENT_STATUS_LABELS } from "./status";
import type { PaymentStatus } from "./types";

// ---------------------------------------------------------------------------
// Aggregate contract
// ---------------------------------------------------------------------------

export interface PaymentTrendPoint {
  /** `YYYY-MM-DD`, UTC. */
  date: string;
  submitted: number;
  approved: number;
  rejected: number;
  /** Approved value collected on that day. */
  amount: number;
}

export interface PaymentTurnaround {
  /** Seconds between submission and the organizer decision. */
  average: number | null;
  median: number | null;
  fastest: number | null;
  slowest: number | null;
}

export const EMPTY_TURNAROUND: PaymentTurnaround = Object.freeze({
  average: null,
  median: null,
  fastest: null,
  slowest: null,
});

/** The shape `organizer_payment_report` returns, normalised by the service. */
export interface PaymentAggregate {
  entryFee: number;
  currency: string;
  total: number;
  statusCounts: Readonly<Partial<Record<PaymentStatus, number>>>;
  amountByStatus: Readonly<Partial<Record<PaymentStatus, number>>>;
  reuploadRequested: number;
  decided: number;
  turnaround: PaymentTurnaround;
  trend: readonly PaymentTrendPoint[];
}

export const EMPTY_PAYMENT_AGGREGATE: PaymentAggregate = Object.freeze({
  entryFee: 0,
  currency: "INR",
  total: 0,
  statusCounts: Object.freeze({}),
  amountByStatus: Object.freeze({}),
  reuploadRequested: 0,
  decided: 0,
  turnaround: EMPTY_TURNAROUND,
  trend: Object.freeze([]),
});

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function pick(counts: Readonly<Partial<Record<string, number>>>, ...keys: readonly string[]) {
  let total = 0;
  for (const key of keys) total += counts[key] ?? 0;
  return total;
}

// ---------------------------------------------------------------------------
// Payment summary
// ---------------------------------------------------------------------------

export interface PaymentSummaryLine {
  status: PaymentStatus;
  label: string;
  count: number;
  amount: number;
  /** Share of all payment records, 0..1 rounded to four decimals. */
  share: number;
}

export interface PaymentSummaryReport {
  total: number;
  currency: string;
  lines: readonly PaymentSummaryLine[];
  /**
   * Re-upload requests are a *history* fact, not a fifth status: the payment
   * returns to `submitted`. It is reported separately so the status lines still
   * add up to the total.
   */
  reuploadRequested: number;
}

/** One line per status the payment machine knows — reserved ones included. */
export function buildPaymentSummaryReport(aggregate: PaymentAggregate): PaymentSummaryReport {
  const total = aggregate.total;
  return {
    total,
    currency: aggregate.currency,
    lines: Object.freeze(
      PAYMENT_STATUSES.map((status) => {
        const count = aggregate.statusCounts[status] ?? 0;
        return {
          status,
          label: PAYMENT_STATUS_LABELS[status],
          count,
          amount: round2(aggregate.amountByStatus[status] ?? 0),
          share: total === 0 ? 0 : round4(count / total),
        };
      }),
    ),
    reuploadRequested: aggregate.reuploadRequested,
  };
}

// ---------------------------------------------------------------------------
// Revenue
// ---------------------------------------------------------------------------

export interface RevenueReport {
  currency: string;
  entryFee: number;
  /** Approved money — the only figure an organizer may treat as banked. */
  collected: number;
  /** Submitted + awaiting verification: claimed but not yet accepted. */
  pending: number;
  rejected: number;
  /** entryFee × payment records, i.e. what full collection would look like. */
  expected: number;
  /** collected / expected, 0..1; `null` when the tournament is free. */
  collectionRate: number | null;
  /** Approved payment count, for "N of M paid". */
  paidCount: number;
  outstandingCount: number;
}

export function buildRevenueReport(aggregate: PaymentAggregate): RevenueReport {
  const collected = round2(aggregate.amountByStatus["approved"] ?? 0);
  const pending = round2(pick(aggregate.amountByStatus, "submitted", "pending_verification"));
  const rejected = round2(aggregate.amountByStatus["rejected"] ?? 0);
  const expected = round2(aggregate.entryFee * aggregate.total);
  const paidCount = aggregate.statusCounts["approved"] ?? 0;
  return {
    currency: aggregate.currency,
    entryFee: aggregate.entryFee,
    collected,
    pending,
    rejected,
    expected,
    collectionRate: expected === 0 ? null : round4(Math.min(1, collected / expected)),
    paidCount,
    outstandingCount: Math.max(0, aggregate.total - paidCount),
  };
}

// ---------------------------------------------------------------------------
// Approval turnaround
// ---------------------------------------------------------------------------

export interface TurnaroundReport extends PaymentTurnaround {
  decided: number;
  pending: number;
  /** Decided share of all payments, 0..1. */
  completion: number;
}

export function buildTurnaroundReport(aggregate: PaymentAggregate): TurnaroundReport {
  const pending = pick(aggregate.statusCounts, "submitted", "pending_verification");
  return {
    ...aggregate.turnaround,
    decided: aggregate.decided,
    pending,
    completion: aggregate.total === 0 ? 0 : round4(aggregate.decided / aggregate.total),
  };
}

/** Human-readable duration for a second count. Never a locale library. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86_400) return `${round2(seconds / 3600)}h`;
  return `${round2(seconds / 86_400)}d`;
}

// ---------------------------------------------------------------------------
// Trend
// ---------------------------------------------------------------------------

export interface PaymentTrendReport {
  points: readonly PaymentTrendPoint[];
  peak: PaymentTrendPoint | null;
  submittedTotal: number;
  approvedTotal: number;
  amountTotal: number;
}

const EMPTY_POINT = Object.freeze({
  submitted: 0,
  approved: 0,
  rejected: 0,
  amount: 0,
});

/** Fills the gap days so a chart or table has one row per calendar day. */
export function buildPaymentTrendReport(
  aggregate: PaymentAggregate,
  options: { days?: number; today?: string } = {},
): PaymentTrendReport {
  const supplied = new Map(aggregate.trend.map((point) => [point.date, point]));
  const days = options.days ?? 30;
  const end =
    options.today ??
    aggregate.trend[aggregate.trend.length - 1]?.date ??
    new Date().toISOString().slice(0, 10);
  const endMs = Date.parse(`${end}T00:00:00Z`);

  const points: PaymentTrendPoint[] = [];
  if (Number.isFinite(endMs)) {
    for (let index = days - 1; index >= 0; index -= 1) {
      const date = new Date(endMs - index * 86_400_000).toISOString().slice(0, 10);
      points.push(supplied.get(date) ?? { date, ...EMPTY_POINT });
    }
  }

  const peak = points.reduce<PaymentTrendPoint | null>(
    (best, point) => (best === null || point.submitted > best.submitted ? point : best),
    null,
  );

  return {
    points: Object.freeze(points),
    peak: peak !== null && peak.submitted > 0 ? peak : null,
    submittedTotal: points.reduce((sum, point) => sum + point.submitted, 0),
    approvedTotal: points.reduce((sum, point) => sum + point.approved, 0),
    amountTotal: round2(points.reduce((sum, point) => sum + point.amount, 0)),
  };
}

// ---------------------------------------------------------------------------
// Composite report + CSV
// ---------------------------------------------------------------------------

export interface PaymentReport {
  summary: PaymentSummaryReport;
  revenue: RevenueReport;
  turnaround: TurnaroundReport;
  trend: PaymentTrendReport;
}

export function buildPaymentReport(
  aggregate: PaymentAggregate,
  options: { days?: number; today?: string } = {},
): PaymentReport {
  return {
    summary: buildPaymentSummaryReport(aggregate),
    revenue: buildRevenueReport(aggregate),
    turnaround: buildTurnaroundReport(aggregate),
    trend: buildPaymentTrendReport(aggregate, options),
  };
}

export type PaymentReportId = "summary" | "revenue" | "turnaround" | "trend";

export const PAYMENT_REPORT_IDS: readonly PaymentReportId[] = Object.freeze([
  "summary",
  "revenue",
  "turnaround",
  "trend",
]);

export const PAYMENT_REPORT_LABELS: Readonly<Record<PaymentReportId, string>> = Object.freeze({
  summary: "Payment summary",
  revenue: "Revenue summary",
  turnaround: "Approval turnaround",
  trend: "Payment trend",
});

/** Deterministic CSV for one report section. */
export function paymentReportToCsv(report: PaymentReport, id: PaymentReportId): string {
  switch (id) {
    case "summary":
      return toCsv(
        ["status", "label", "count", "amount", "share"],
        [
          ...report.summary.lines.map((line) => [
            line.status,
            line.label,
            line.count,
            line.amount,
            line.share,
          ]),
          ["reupload_requested", "Re-upload requested", report.summary.reuploadRequested, "", ""],
          ["total", "Total", report.summary.total, "", ""],
        ],
      );
    case "revenue":
      return toCsv(
        ["metric", "value"],
        [
          ["currency", report.revenue.currency],
          ["entry_fee", report.revenue.entryFee],
          ["collected", report.revenue.collected],
          ["pending", report.revenue.pending],
          ["rejected", report.revenue.rejected],
          ["expected", report.revenue.expected],
          ["collection_rate", report.revenue.collectionRate ?? ""],
          ["paid_count", report.revenue.paidCount],
          ["outstanding_count", report.revenue.outstandingCount],
        ],
      );
    case "turnaround":
      return toCsv(
        ["metric", "seconds"],
        [
          ["average", report.turnaround.average ?? ""],
          ["median", report.turnaround.median ?? ""],
          ["fastest", report.turnaround.fastest ?? ""],
          ["slowest", report.turnaround.slowest ?? ""],
          ["decided", report.turnaround.decided],
          ["pending", report.turnaround.pending],
        ],
      );
    case "trend":
      return toCsv(
        ["date", "submitted", "approved", "rejected", "amount"],
        report.trend.points.map((point) => [
          point.date,
          point.submitted,
          point.approved,
          point.rejected,
          point.amount,
        ]),
      );
  }
}

/** Money for display, delegated to the Phase 3.1 formatter. */
export function formatReportAmount(amount: number, currency: string): string {
  return formatPaymentAmount(amount, currency);
}
