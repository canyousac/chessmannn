/**
 * Pure date/aggregation helpers for the dashboard analytics service.
 * Kept out of `*.functions.ts` so server-function splitting stays safe.
 *
 * Time model
 * ----------
 * Every bucket is a *calendar month in the viewer's timezone*, represented as
 * an ISO key ("2026-08"). Working in month keys instead of absolute Date
 * boundaries removes inclusive/exclusive and UTC-vs-local edge cases:
 *   - `start_date` is a SQL `date` (no time, no zone) → its month is read
 *     straight off the string, never shifted by a timezone conversion.
 *   - `created_at` is a timestamptz fallback → converted into the viewer's
 *     timezone before the month is read, so an event created at 00:30 IST
 *     lands in the Indian calendar month, not the UTC one.
 */
import type { DashboardPeriod, ParticipationPoint } from "./dashboard.types";

/** Ordered list of calendar month keys covered by a period selection. */
export interface PeriodRange {
  /** Month keys, oldest first, e.g. ["2026-03", …, "2026-08"]. */
  keys: string[];
  /** Same keys as a set, for O(1) membership tests. */
  keySet: Set<string>;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function keyOf(year: number, monthIndex: number): string {
  const y = year + Math.floor(monthIndex / 12);
  const m = ((monthIndex % 12) + 12) % 12;
  return `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** Year/month of an instant in the given IANA timezone (UTC when unknown). */
export function zonedYearMonth(date: Date, timeZone?: string): { year: number; month: number } {
  if (!timeZone) return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
    }).formatToParts(date);
    const year = Number(parts.find((p) => p.type === "year")?.value);
    const month = Number(parts.find((p) => p.type === "month")?.value);
    if (Number.isFinite(year) && Number.isFinite(month)) return { year, month: month - 1 };
  } catch {
    // Unknown timezone identifier — fall through to UTC.
  }
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
}

/**
 * Resolves a period selection into the calendar months it covers, in the
 * viewer's timezone. Months with no activity stay in the list on purpose.
 */
export function resolvePeriodRange(
  period: DashboardPeriod,
  now: Date = new Date(),
  timeZone?: string,
): PeriodRange {
  const { year, month } = zonedYearMonth(now, timeZone);
  const span = (count: number, endOffset = 0) => {
    const keys: string[] = [];
    for (let i = count - 1; i >= 0; i -= 1) keys.push(keyOf(year, month - i + endOffset));
    return keys;
  };

  let keys: string[];
  switch (period) {
    case "this-month":
      keys = span(1);
      break;
    case "last-month":
      keys = span(1, -1);
      break;
    case "last-3-months":
      keys = span(3);
      break;
    case "last-6-months":
      keys = span(6);
      break;
    case "last-12-months":
      keys = span(12);
      break;
    case "this-year":
      keys = span(month + 1);
      break;
  }
  return { keys, keySet: new Set(keys) };
}

/**
 * The month a record belongs to. `start_date` is the real calendar date the
 * event/tournament is conducted on and is authoritative; `created_at` is only
 * a fallback for rows that never got one.
 */
export function recordMonthKey(
  startDate: string | null,
  createdAt: string,
  timeZone?: string,
): string {
  if (startDate && /^\d{4}-\d{2}/.test(startDate)) return startDate.slice(0, 7);
  const { year, month } = zonedYearMonth(new Date(createdAt), timeZone);
  return keyOf(year, month);
}

/** Human labels for a month key. */
export function monthLabels(key: string): { month: string; shortMonth: string } {
  const index = Number(key.slice(5, 7)) - 1;
  const name = MONTH_NAMES[index] ?? key;
  return { month: name, shortMonth: name.slice(0, 3) };
}

/**
 * Statuses visible to the organization on the list pages (everything but
 * archived). Used by the participation series.
 */
export const COUNTED_EVENT_STATUSES = ["draft", "published", "running", "completed"] as const;
export const COUNTED_TOURNAMENT_STATUSES = [
  "draft",
  "registration",
  "running",
  "finished",
] as const;

export interface DatedRecord {
  id: string;
  status: string;
  start_date: string | null;
  created_at: string;
}

/** Groups conducted records into month keys within the range. */
export function groupByMonth(
  rows: DatedRecord[],
  allowedStatuses: readonly string[],
  range: PeriodRange,
  timeZone?: string,
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const row of rows) {
    if (!allowedStatuses.includes(row.status)) continue;
    const key = recordMonthKey(row.start_date, row.created_at, timeZone);
    if (!range.keySet.has(key)) continue;
    const bucket = map.get(key);
    if (bucket) bucket.push(row.id);
    else map.set(key, [row.id]);
  }
  return map;
}

export function buildSeries(
  range: PeriodRange,
  eventsByMonth: Map<string, string[]>,
  tournamentsByMonth: Map<string, string[]>,
  playersByMonth: Map<string, Set<string>>,
): ParticipationPoint[] {
  return range.keys.map((key) => ({
    key,
    ...monthLabels(key),
    events: eventsByMonth.get(key)?.length ?? 0,
    tournaments: tournamentsByMonth.get(key)?.length ?? 0,
    players: playersByMonth.get(key)?.size ?? 0,
  }));
}
