// Phase 6.1 — check-in console roster derivations (pure).
//
// Sorting, pagination and the segmented status counts used by the check-in
// console. Presentation-level derivations only: attendance rules, eligibility
// and filtering still live in `attendance.ts`. No IO, no React.

import {
  ATTENDANCE_FILTER_LABELS,
  attendanceState,
  matchesFilter,
  type AttendanceFilter,
  type AttendanceRow,
} from "@/lib/checkin/attendance";

export type RosterSort = "name" | "registration" | "checked_in_at" | "status";

export const ROSTER_SORT_LABELS: Readonly<Record<RosterSort, string>> = Object.freeze({
  name: "Player name",
  registration: "Registration ID",
  checked_in_at: "Check-in time",
  status: "Status",
});

export const ROSTER_SORTS: readonly RosterSort[] = Object.freeze([
  "name",
  "registration",
  "checked_in_at",
  "status",
] as const);

/** Deterministic order for the status sort — operational priority first. */
const STATE_ORDER: Readonly<Record<string, number>> = Object.freeze({
  pending: 0,
  payment_pending: 1,
  checked_in: 2,
  cancelled: 3,
});

function compareText(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null || a === "") return 1;
  if (b === null || b === "") return -1;
  return a.localeCompare(b);
}

export function sortRoster(rows: readonly AttendanceRow[], sort: RosterSort): AttendanceRow[] {
  const next = [...rows];
  switch (sort) {
    case "registration":
      next.sort((a, b) => compareText(a.registration_number, b.registration_number));
      break;
    case "checked_in_at":
      // Most recent arrival first; players still to arrive sink to the bottom.
      next.sort((a, b) => {
        if (a.checked_in_at === b.checked_in_at) return compareText(a.full_name, b.full_name);
        if (!a.checked_in_at) return 1;
        if (!b.checked_in_at) return -1;
        return b.checked_in_at.localeCompare(a.checked_in_at);
      });
      break;
    case "status":
      next.sort((a, b) => {
        const delta =
          (STATE_ORDER[attendanceState(a)] ?? 9) - (STATE_ORDER[attendanceState(b)] ?? 9);
        return delta !== 0 ? delta : compareText(a.full_name, b.full_name);
      });
      break;
    case "name":
    default:
      next.sort((a, b) => compareText(a.full_name, b.full_name));
      break;
  }
  return next;
}

export const ROSTER_PAGE_SIZE = 10;

export interface RosterPage<T> {
  items: T[];
  page: number;
  pageCount: number;
  /** 1-based index of the first item on the page; 0 when the page is empty. */
  from: number;
  to: number;
  total: number;
}

export function paginate<T>(
  items: readonly T[],
  page: number,
  pageSize: number = ROSTER_PAGE_SIZE,
): RosterPage<T> {
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(page, 1), pageCount);
  const start = (current - 1) * pageSize;
  const slice = items.slice(start, start + pageSize);
  return {
    items: slice,
    page: current,
    pageCount,
    from: slice.length === 0 ? 0 : start + 1,
    to: start + slice.length,
    total,
  };
}

/** Compact `‹ 1 2 3 … 32 ›` page tokens. `null` renders an ellipsis. */
export function pageTokens(page: number, pageCount: number): (number | null)[] {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, index) => index + 1);
  const tokens: (number | null)[] = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(pageCount - 1, page + 1);
  if (start > 2) tokens.push(null);
  for (let index = start; index <= end; index += 1) tokens.push(index);
  if (end < pageCount - 1) tokens.push(null);
  tokens.push(pageCount);
  return tokens;
}

export interface StatusTab {
  filter: AttendanceFilter;
  label: string;
  count: number;
}

/** Segmented counts — always derived from the loaded roster, never hardcoded. */
export function statusTabs(rows: readonly AttendanceRow[]): StatusTab[] {
  const filters: AttendanceFilter[] = ["all", "checked_in", "pending", "cancelled"];
  return filters.map((filter) => ({
    filter,
    label: filter === "all" ? "All" : ATTENDANCE_FILTER_LABELS[filter],
    count: rows.filter((row) => matchesFilter(row, filter)).length,
  }));
}

/** "AK" for Arjun Kumar — avatar fallback initials. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** "Round 1 • 24 Aug 2026 (Sat)" — omits parts the tournament does not have. */
export function consoleSubtitle(round: number | null, date: string | null): string {
  const parts: string[] = [];
  if (typeof round === "number" && round > 0) parts.push(`Round ${round}`);
  if (date) {
    const parsed = new Date(date);
    if (!Number.isNaN(parsed.getTime())) {
      parts.push(
        parsed.toLocaleDateString(undefined, {
          day: "2-digit",
          month: "short",
          year: "numeric",
          weekday: "short",
        }),
      );
    }
  }
  return parts.join(" • ");
}
