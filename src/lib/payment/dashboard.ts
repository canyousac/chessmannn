// Payments dashboard — pure engine (no React, no Supabase, no server fns).
//
// Everything here is a deterministic transformation over payment and refund
// rows the server has already scoped to the caller's organization. Keeping the
// maths pure makes the whole overview unit-testable without a database, and
// guarantees the KPI cards, chart, donut and list can never disagree with each
// other because they all derive from these same functions.

import type { PaymentStatus } from "./types";

/** The three buckets the dashboard presents; the domain has finer states. */
export type DashboardBucket = "paid" | "pending" | "failed";

export function paymentBucket(status: PaymentStatus): DashboardBucket {
  if (status === "approved") return "paid";
  if (status === "rejected") return "failed";
  return "pending";
}

export interface DashboardPaymentRow {
  status: PaymentStatus;
  amount: number;
  /** ISO timestamp used to place the row on the trend chart. */
  submittedAt: string;
  tournamentId: string | null;
  method: string | null;
  provider: string | null;
}

export interface DashboardRefundRow {
  status: string;
  amount: number;
  /** ISO timestamp used to place the refund on the trend chart. */
  createdAt: string;
  tournamentId: string | null;
}

/** Only terminal successful refunds count as money returned. */
const REFUND_SUCCEEDED = "succeeded";

export interface DashboardTotals {
  /** Approved money — the only figure that may be treated as banked. */
  collected: number;
  /** Succeeded refunds in the window. */
  refunded: number;
  /** collected − refunded. */
  net: number;
  paidCount: number;
  pendingCount: number;
  failedCount: number;
}

const EMPTY_TOTALS: DashboardTotals = Object.freeze({
  collected: 0,
  refunded: 0,
  net: 0,
  paidCount: 0,
  pendingCount: 0,
  failedCount: 0,
});

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeTotals(
  payments: readonly DashboardPaymentRow[],
  refunds: readonly DashboardRefundRow[],
): DashboardTotals {
  if (payments.length === 0 && refunds.length === 0) return EMPTY_TOTALS;
  let collected = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let failedCount = 0;
  for (const row of payments) {
    const bucket = paymentBucket(row.status);
    if (bucket === "paid") {
      collected += row.amount;
      paidCount += 1;
    } else if (bucket === "pending") {
      pendingCount += 1;
    } else {
      failedCount += 1;
    }
  }
  const refunded = refunds
    .filter((row) => row.status === REFUND_SUCCEEDED)
    .reduce((sum, row) => sum + row.amount, 0);
  collected = round2(collected);
  const refundedRounded = round2(refunded);
  return {
    collected,
    refunded: refundedRounded,
    net: round2(collected - refundedRounded),
    paidCount,
    pendingCount,
    failedCount,
  };
}

/**
 * Percent change against the previous window, one decimal. `null` means
 * "no comparison possible" (previous was zero but current is not) — the UI
 * renders that as "New", never as "+∞%" or a fake 0%.
 */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export interface DashboardTrendPoint {
  /** `YYYY-MM-DD`, UTC. */
  date: string;
  collected: number;
  refunded: number;
}

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * One point per calendar day in the window, gap days included so the chart
 * never compresses quiet days. Payments land on their submission day,
 * refunds on their creation day.
 */
export function buildDashboardTrend(
  payments: readonly DashboardPaymentRow[],
  refunds: readonly DashboardRefundRow[],
  options: { days: number; today: string },
): readonly DashboardTrendPoint[] {
  const collectedByDay = new Map<string, number>();
  const refundedByDay = new Map<string, number>();
  for (const row of payments) {
    if (paymentBucket(row.status) !== "paid") continue;
    const key = dayKey(row.submittedAt);
    collectedByDay.set(key, (collectedByDay.get(key) ?? 0) + row.amount);
  }
  for (const row of refunds) {
    if (row.status !== REFUND_SUCCEEDED) continue;
    const key = dayKey(row.createdAt);
    refundedByDay.set(key, (refundedByDay.get(key) ?? 0) + row.amount);
  }

  const endMs = Date.parse(`${options.today}T00:00:00Z`);
  const points: DashboardTrendPoint[] = [];
  if (!Number.isFinite(endMs)) return Object.freeze(points);
  for (let index = options.days - 1; index >= 0; index -= 1) {
    const date = new Date(endMs - index * 86_400_000).toISOString().slice(0, 10);
    points.push({
      date,
      collected: round2(collectedByDay.get(date) ?? 0),
      refunded: round2(refundedByDay.get(date) ?? 0),
    });
  }
  return Object.freeze(points);
}

export interface MethodSlice {
  /** Stable key for React and hover state. */
  key: string;
  label: string;
  amount: number;
  count: number;
  /** Share of collected money in the window, 0..1 rounded to four decimals. */
  share: number;
}

/** Collected money grouped by payment method, largest first. */
export function groupAmountsByMethod(
  payments: readonly DashboardPaymentRow[],
  labelFor: (row: DashboardPaymentRow) => string,
): readonly MethodSlice[] {
  const groups = new Map<string, { label: string; amount: number; count: number }>();
  for (const row of payments) {
    if (paymentBucket(row.status) !== "paid") continue;
    const label = labelFor(row);
    const key = label;
    const group = groups.get(key) ?? { label, amount: 0, count: 0 };
    group.amount += row.amount;
    group.count += 1;
    groups.set(key, group);
  }
  const total = [...groups.values()].reduce((sum, group) => sum + group.amount, 0);
  return Object.freeze(
    [...groups.entries()]
      .map(([key, group]) => ({
        key,
        label: group.label,
        amount: round2(group.amount),
        count: group.count,
        share: total === 0 ? 0 : Math.round((group.amount / total) * 10000) / 10000,
      }))
      .sort((a, b) => b.amount - a.amount),
  );
}
