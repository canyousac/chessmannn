// Phase 2.6 — registration reporting (pure engine).
//
// Reports are derived on read from a SQL aggregate (ADR-0003): nothing is
// stored, and the full registration table is never loaded to produce them.
// Capacity numbers come from `resolveCapacity`, statuses from the status
// machine's vocabulary, so a report can never disagree with the inbox.

import { toCsv } from "@/lib/export/csv";

import { resolveCapacity } from "./capacity";
import type { DuplicateConfidence } from "./duplicate-scoring";
import { REGISTRATION_STATUSES, type RegistrationStatus } from "./status";

export type RegistrationSourceName = "public" | "organizer" | "import";

export const REGISTRATION_SOURCES: readonly RegistrationSourceName[] = Object.freeze([
  "public",
  "organizer",
  "import",
]);

export const DUPLICATE_CONFIDENCES: readonly DuplicateConfidence[] = Object.freeze([
  "exact",
  "high",
  "medium",
  "low",
]);

export interface TrendPoint {
  /** `YYYY-MM-DD`, UTC. */
  date: string;
  submitted: number;
  approved: number;
}

/** The SQL aggregate shape `organizer_registration_report` returns. */
export interface RegistrationAggregate {
  capacity: number | null;
  waitlistEnabled: boolean;
  statusCounts: Readonly<Partial<Record<RegistrationStatus, number>>>;
  sourceCounts: Readonly<Partial<Record<RegistrationSourceName, number>>>;
  duplicateCounts: Readonly<Partial<Record<DuplicateConfidence, number>>>;
  trend: readonly TrendPoint[];
  total: number;
  reviewed: number;
  deleted: number;
}

export const EMPTY_AGGREGATE: RegistrationAggregate = Object.freeze({
  capacity: null,
  waitlistEnabled: true,
  statusCounts: Object.freeze({}),
  sourceCounts: Object.freeze({}),
  duplicateCounts: Object.freeze({}),
  trend: Object.freeze([]),
  total: 0,
  reviewed: 0,
  deleted: 0,
});

function count(
  counts: Readonly<Partial<Record<string, number>>>,
  ...keys: readonly string[]
): number {
  let total = 0;
  for (const key of keys) total += counts[key] ?? 0;
  return total;
}

// ---------------------------------------------------------------------------
// Summary report
// ---------------------------------------------------------------------------

export interface SummaryLine {
  status: RegistrationStatus;
  label: string;
  count: number;
  /** Share of the non-deleted total, 0..1 rounded to four decimals. */
  share: number;
}

export const STATUS_LABELS: Readonly<Record<RegistrationStatus, string>> = Object.freeze({
  pending: "Pending",
  payment_pending: "Payment pending",
  waitlisted: "Waitlisted",
  approved: "Approved",
  checked_in: "Checked in",
  rejected: "Rejected",
  cancelled: "Cancelled",
  withdrawn: "Withdrawn",
});

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export interface RegistrationSummaryReport {
  total: number;
  lines: readonly SummaryLine[];
}

/** One line per status the machine knows, including reserved future statuses. */
export function buildSummaryReport(aggregate: RegistrationAggregate): RegistrationSummaryReport {
  const total = aggregate.total;
  return {
    total,
    lines: Object.freeze(
      REGISTRATION_STATUSES.map((status) => {
        const value = aggregate.statusCounts[status] ?? 0;
        return {
          status,
          label: STATUS_LABELS[status],
          count: value,
          share: total === 0 ? 0 : round4(value / total),
        };
      }),
    ),
  };
}

// ---------------------------------------------------------------------------
// Capacity report
// ---------------------------------------------------------------------------

export interface CapacityReport {
  capacity: number | null;
  consumed: number;
  remaining: number | null;
  waitlisted: number;
  isUnlimited: boolean;
  isFull: boolean;
  /** 0..1 of capacity used; `null` when unlimited. */
  utilization: number | null;
  reason: string;
}

/** Delegates every decision to `resolveCapacity`; adds no arithmetic. */
export function buildCapacityReport(aggregate: RegistrationAggregate): CapacityReport {
  const approved = count(aggregate.statusCounts, "approved", "checked_in");
  const pending = count(aggregate.statusCounts, "pending", "payment_pending");
  const waitlisted = count(aggregate.statusCounts, "waitlisted");
  const result = resolveCapacity({
    capacity: aggregate.capacity,
    approved,
    pending,
    waitlisted,
    waitlistEnabled: aggregate.waitlistEnabled,
  });
  return {
    capacity: result.capacity,
    consumed: result.consumed,
    remaining: result.remainingCapacity,
    waitlisted: result.waitlisted,
    isUnlimited: result.isUnlimited,
    isFull: result.isFull,
    utilization:
      result.capacity === null || result.capacity === 0
        ? null
        : round4(Math.min(1, result.consumed / result.capacity)),
    reason: result.reason,
  };
}

// ---------------------------------------------------------------------------
// Duplicate report
// ---------------------------------------------------------------------------

export interface DuplicateSummaryReport {
  flagged: number;
  /** Share of all registrations that carry a duplicate report. */
  rate: number;
  byConfidence: readonly { confidence: DuplicateConfidence; count: number }[];
}

export function buildDuplicateReport(aggregate: RegistrationAggregate): DuplicateSummaryReport {
  const byConfidence = DUPLICATE_CONFIDENCES.map((confidence) => ({
    confidence,
    count: aggregate.duplicateCounts[confidence] ?? 0,
  }));
  const flagged = byConfidence.reduce((sum, item) => sum + item.count, 0);
  return {
    flagged,
    rate: aggregate.total === 0 ? 0 : round4(flagged / aggregate.total),
    byConfidence: Object.freeze(byConfidence),
  };
}

// ---------------------------------------------------------------------------
// Submission trend
// ---------------------------------------------------------------------------

export interface TrendReport {
  points: readonly TrendPoint[];
  peak: TrendPoint | null;
  submittedTotal: number;
  approvedTotal: number;
}

/** Fills the gap days so a chart or table has one row per calendar day. */
export function buildTrendReport(
  aggregate: RegistrationAggregate,
  options: { days?: number; today?: string } = {},
): TrendReport {
  const supplied = new Map(aggregate.trend.map((point) => [point.date, point]));
  const days = options.days ?? 30;
  const end =
    options.today ??
    aggregate.trend[aggregate.trend.length - 1]?.date ??
    new Date().toISOString().slice(0, 10);
  const endMs = Date.parse(`${end}T00:00:00Z`);

  const points: TrendPoint[] = [];
  if (Number.isFinite(endMs)) {
    for (let index = days - 1; index >= 0; index -= 1) {
      const date = new Date(endMs - index * 86_400_000).toISOString().slice(0, 10);
      points.push(supplied.get(date) ?? { date, submitted: 0, approved: 0 });
    }
  }

  const peak = points.reduce<TrendPoint | null>(
    (best, point) => (best === null || point.submitted > best.submitted ? point : best),
    null,
  );

  return {
    points: Object.freeze(points),
    peak: peak !== null && peak.submitted > 0 ? peak : null,
    submittedTotal: points.reduce((sum, point) => sum + point.submitted, 0),
    approvedTotal: points.reduce((sum, point) => sum + point.approved, 0),
  };
}

// ---------------------------------------------------------------------------
// Composite report + CSV
// ---------------------------------------------------------------------------

export interface RegistrationReport {
  summary: RegistrationSummaryReport;
  capacity: CapacityReport;
  duplicates: DuplicateSummaryReport;
  trend: TrendReport;
  sources: readonly { source: RegistrationSourceName; count: number }[];
}

export function buildRegistrationReport(
  aggregate: RegistrationAggregate,
  options: { days?: number; today?: string } = {},
): RegistrationReport {
  return {
    summary: buildSummaryReport(aggregate),
    capacity: buildCapacityReport(aggregate),
    duplicates: buildDuplicateReport(aggregate),
    trend: buildTrendReport(aggregate, options),
    sources: Object.freeze(
      REGISTRATION_SOURCES.map((source) => ({
        source,
        count: aggregate.sourceCounts[source] ?? 0,
      })),
    ),
  };
}

export type RegistrationReportId = "summary" | "capacity" | "duplicates" | "trend" | "sources";

export const REPORT_LABELS: Readonly<Record<RegistrationReportId, string>> = Object.freeze({
  summary: "Registration summary",
  capacity: "Capacity report",
  duplicates: "Duplicate report",
  trend: "Submission trend",
  sources: "Registration sources",
});

/** Deterministic CSV for one report section. */
export function reportToCsv(report: RegistrationReport, id: RegistrationReportId): string {
  switch (id) {
    case "summary":
      return toCsv(
        ["status", "label", "count", "share"],
        report.summary.lines.map((line) => [line.status, line.label, line.count, line.share]),
      );
    case "capacity":
      return toCsv(
        ["metric", "value"],
        [
          ["capacity", report.capacity.capacity ?? "unlimited"],
          ["consumed", report.capacity.consumed],
          ["remaining", report.capacity.remaining ?? "unlimited"],
          ["waitlisted", report.capacity.waitlisted],
          ["utilization", report.capacity.utilization ?? ""],
          ["full", report.capacity.isFull ? "yes" : "no"],
          ["reason", report.capacity.reason],
        ],
      );
    case "duplicates":
      return toCsv(
        ["confidence", "count"],
        report.duplicates.byConfidence.map((item) => [item.confidence, item.count]),
      );
    case "trend":
      return toCsv(
        ["date", "submitted", "approved"],
        report.trend.points.map((point) => [point.date, point.submitted, point.approved]),
      );
    case "sources":
      return toCsv(
        ["source", "count"],
        report.sources.map((item) => [item.source, item.count]),
      );
  }
}
