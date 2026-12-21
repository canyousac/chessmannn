// Phase 3.6 — lightweight payment analytics (pure engine, ADR-0028 §7).
//
// Widgets only. Every number is derived from the same SQL aggregate the reports
// use, so an analytics tile can never disagree with the report beside it. No
// new rule, no second revenue calculation, no chart library.

import {
  buildPaymentTrendReport,
  buildRevenueReport,
  buildTurnaroundReport,
  formatDuration,
  formatReportAmount,
  type PaymentAggregate,
  type PaymentTrendPoint,
} from "./reports";

export type PaymentWidgetFormat = "count" | "percent" | "currency" | "duration";

export interface PaymentWidget {
  id:
    | "payments_received"
    | "payments_pending"
    | "approval_rate"
    | "average_verification_time"
    | "revenue_collected"
    | "reupload_rate";
  label: string;
  /** `null` when the metric is not applicable yet (no decisions, free entry…). */
  value: number | null;
  format: PaymentWidgetFormat;
  detail: string;
  /** Only set for `currency` widgets. */
  currency?: string;
}

export interface PaymentAnalytics {
  widgets: readonly PaymentWidget[];
  /** Daily series behind the payment trend and the sparkline. */
  perDay: readonly PaymentTrendPoint[];
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function pick(counts: Readonly<Partial<Record<string, number>>>, ...keys: readonly string[]) {
  let total = 0;
  for (const key of keys) total += counts[key] ?? 0;
  return total;
}

/**
 * Approval rate counts decided payments only: a payment still awaiting a human
 * decision has not been declined and must not drag the rate down.
 */
export function paymentApprovalRate(aggregate: PaymentAggregate): number | null {
  const approved = aggregate.statusCounts["approved"] ?? 0;
  const rejected = aggregate.statusCounts["rejected"] ?? 0;
  const decided = approved + rejected;
  return decided === 0 ? null : round4(approved / decided);
}

/** Share of payments that were ever sent back for a new proof. */
export function reuploadRate(aggregate: PaymentAggregate): number | null {
  if (aggregate.total === 0) return null;
  return round4(aggregate.reuploadRequested / aggregate.total);
}

export function buildPaymentAnalytics(
  aggregate: PaymentAggregate,
  options: { days?: number; today?: string } = {},
): PaymentAnalytics {
  const days = options.days ?? 14;
  const trend = buildPaymentTrendReport(aggregate, { ...options, days });
  const revenue = buildRevenueReport(aggregate);
  const turnaround = buildTurnaroundReport(aggregate);
  const approval = paymentApprovalRate(aggregate);
  const reupload = reuploadRate(aggregate);
  const pending = pick(aggregate.statusCounts, "submitted", "pending_verification");

  const widgets: PaymentWidget[] = [
    {
      id: "payments_received",
      label: "Payments received",
      value: aggregate.total,
      format: "count",
      detail: `${trend.submittedTotal} submitted in the last ${days} days`,
    },
    {
      id: "payments_pending",
      label: "Awaiting verification",
      value: pending,
      format: "count",
      detail:
        pending === 0 ? "Nothing is waiting on an organizer" : "Proofs waiting on a human decision",
    },
    {
      id: "approval_rate",
      label: "Approval rate",
      value: approval,
      format: "percent",
      detail:
        approval === null
          ? "No decisions recorded yet"
          : `Approved share of ${turnaround.decided} decided payments`,
    },
    {
      id: "average_verification_time",
      label: "Average verification time",
      value: turnaround.average,
      format: "duration",
      detail:
        turnaround.median === null
          ? "No verified payments yet"
          : `Median ${formatDuration(turnaround.median)} · slowest ${formatDuration(turnaround.slowest)}`,
    },
    {
      id: "revenue_collected",
      label: "Revenue collected",
      value: revenue.collected,
      format: "currency",
      currency: revenue.currency,
      detail:
        revenue.expected === 0
          ? "No entry fee configured"
          : `${formatReportAmount(revenue.pending, revenue.currency)} still pending of ${formatReportAmount(revenue.expected, revenue.currency)} expected`,
    },
    {
      id: "reupload_rate",
      label: "Re-upload rate",
      value: reupload,
      format: "percent",
      detail:
        reupload === null
          ? "No payments yet"
          : `${aggregate.reuploadRequested} of ${aggregate.total} sent back for a new proof`,
    },
  ];

  return { widgets: Object.freeze(widgets), perDay: trend.points };
}

/** Formats a widget value for display without pulling in a locale library. */
export function formatPaymentWidget(widget: PaymentWidget): string {
  if (widget.value === null) return "—";
  switch (widget.format) {
    case "percent":
      return `${Math.round(widget.value * 100)}%`;
    case "currency":
      return formatReportAmount(widget.value, widget.currency ?? "INR");
    case "duration":
      return formatDuration(widget.value);
    case "count":
      return Number.isInteger(widget.value) ? String(widget.value) : widget.value.toFixed(1);
  }
}
