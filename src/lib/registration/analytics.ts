// Phase 2.6 — lightweight registration analytics (pure engine).
//
// Widgets only. Every number is derived from the same SQL aggregate the reports
// use, so an analytics tile can never disagree with the report beside it. No new
// rule, no second capacity or duplicate calculation.

import {
  buildCapacityReport,
  buildDuplicateReport,
  buildTrendReport,
  REGISTRATION_SOURCES,
  type RegistrationAggregate,
  type RegistrationSourceName,
  type TrendPoint,
} from "./reports";

export type WidgetFormat = "count" | "percent" | "ratio";

export interface AnalyticsWidget {
  id:
    | "registrations_per_day"
    | "approval_rate"
    | "duplicate_rate"
    | "capacity_utilization"
    | "waitlist_size"
    | "sources";
  label: string;
  /** `null` when the metric is not applicable (e.g. unlimited capacity). */
  value: number | null;
  format: WidgetFormat;
  detail: string;
}

export interface SourceSlice {
  source: RegistrationSourceName;
  count: number;
  share: number;
}

export interface RegistrationAnalytics {
  widgets: readonly AnalyticsWidget[];
  perDay: readonly TrendPoint[];
  sources: readonly SourceSlice[];
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function pick(counts: Readonly<Partial<Record<string, number>>>, ...keys: string[]): number {
  let total = 0;
  for (const key of keys) total += counts[key] ?? 0;
  return total;
}

/**
 * Approval rate is decided registrations only: pending and waitlisted entries
 * have no decision yet and must not drag the rate down.
 */
export function approvalRate(aggregate: RegistrationAggregate): number | null {
  const approved = pick(aggregate.statusCounts, "approved", "checked_in");
  const declined = pick(aggregate.statusCounts, "rejected", "cancelled", "withdrawn");
  const decided = approved + declined;
  return decided === 0 ? null : round4(approved / decided);
}

export function buildRegistrationAnalytics(
  aggregate: RegistrationAggregate,
  options: { days?: number; today?: string } = {},
): RegistrationAnalytics {
  const days = options.days ?? 14;
  const trend = buildTrendReport(aggregate, { ...options, days });
  const capacity = buildCapacityReport(aggregate);
  const duplicates = buildDuplicateReport(aggregate);
  const waitlisted = pick(aggregate.statusCounts, "waitlisted");
  const rate = approvalRate(aggregate);

  const perDayAverage =
    trend.points.length === 0 ? 0 : round4(trend.submittedTotal / trend.points.length);

  const sources = REGISTRATION_SOURCES.map((source) => {
    const value = aggregate.sourceCounts[source] ?? 0;
    return {
      source,
      count: value,
      share: aggregate.total === 0 ? 0 : round4(value / aggregate.total),
    };
  });

  const widgets: AnalyticsWidget[] = [
    {
      id: "registrations_per_day",
      label: "Registrations per day",
      value: perDayAverage,
      format: "count",
      detail:
        trend.peak === null
          ? `Average over the last ${days} days`
          : `Average over ${days} days · peak ${trend.peak.submitted} on ${trend.peak.date}`,
    },
    {
      id: "approval_rate",
      label: "Approval rate",
      value: rate,
      format: "percent",
      detail: rate === null ? "No decisions recorded yet" : "Approved share of decided entries",
    },
    {
      id: "duplicate_rate",
      label: "Duplicate rate",
      value: duplicates.rate,
      format: "percent",
      detail: `${duplicates.flagged} flagged of ${aggregate.total}`,
    },
    {
      id: "capacity_utilization",
      label: "Capacity utilization",
      value: capacity.utilization,
      format: "percent",
      detail:
        capacity.capacity === null
          ? "Capacity is unlimited"
          : `${capacity.consumed} of ${capacity.capacity} seats held`,
    },
    {
      id: "waitlist_size",
      label: "Waiting list",
      value: waitlisted,
      format: "count",
      detail: aggregate.waitlistEnabled ? "Waiting for a seat" : "Waiting list is disabled",
    },
    {
      id: "sources",
      label: "Public share",
      value:
        aggregate.total === 0
          ? null
          : round4(pick(aggregate.sourceCounts, "public") / aggregate.total),
      format: "percent",
      detail: sources
        .filter((slice) => slice.count > 0)
        .map((slice) => `${slice.source} ${slice.count}`)
        .join(" · "),
    },
  ];

  return {
    widgets: Object.freeze(widgets),
    perDay: trend.points,
    sources: Object.freeze(sources),
  };
}

/** Formats a widget value for display without pulling in a locale library. */
export function formatWidget(widget: AnalyticsWidget): string {
  if (widget.value === null) return "—";
  if (widget.format === "percent") return `${Math.round(widget.value * 100)}%`;
  if (widget.format === "ratio") return widget.value.toFixed(2);
  return Number.isInteger(widget.value) ? String(widget.value) : widget.value.toFixed(1);
}
