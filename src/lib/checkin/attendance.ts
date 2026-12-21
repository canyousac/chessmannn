// Phase 6.0 Sprint 1 — attendance domain (pure).
//
// Everything the Check-In tab derives — summary counters, search matching,
// filtering, facet options — lives here so it is unit-testable and shared by
// later sprints (QR scanning, kiosk mode, pairing hand-off). No IO, no React.
//
// This module reads registration state; it never redefines it. Registration,
// payment and pairing remain the owners of their own status values.

import type { RegistrationStatus } from "@/services/registration/registration.types";

export type CheckInMethod = "manual" | "qr" | "kiosk" | "import";

export const CHECK_IN_METHOD_LABELS: Readonly<Record<CheckInMethod, string>> = Object.freeze({
  manual: "Manual",
  qr: "QR scan",
  kiosk: "Kiosk",
  import: "Import",
});

/** One registrant as seen by the check-in desk. */
export interface AttendanceRow {
  registration_id: string;
  /** Canonical player linked when this registration was approved. */
  player_id?: string | null;
  full_name: string;
  registration_number: string | null;
  email: string | null;
  /** Guardian / parent name when the registration form collected one. */
  parent_name: string | null;
  phone: string | null;
  fide_id: string | null;
  rating: number | null;
  section: string | null;
  category: string | null;
  status: RegistrationStatus;
  payment_status: string | null;
  checked_in: boolean;
  checked_in_at: string | null;
  checked_in_by: string | null;
  method: CheckInMethod | null;
}

/** Statuses that put a player on the floor on tournament day. */
export const ATTENDANCE_CONFIRMED_STATUSES: readonly RegistrationStatus[] = Object.freeze([
  "approved",
  "checked_in",
]);

/** Statuses that are out of the event and never counted as attendance. */
export const ATTENDANCE_INACTIVE_STATUSES: readonly RegistrationStatus[] = Object.freeze([
  "cancelled",
  "withdrawn",
  "rejected",
]);

/**
 * Payment states that clear a player for the floor. Free entries have `null`.
 * Single source of truth: QR scanning, manual check-in and the roster badges
 * all read this list, so eligibility can never drift between entry methods.
 *
 * Sprint 7: the `payment_status` enum is exactly
 * submitted | pending_verification | approved | rejected — there is no
 * `waived` value, and the public SQL predicate in migration
 * 20260827000000 accepts only `approved`. Keeping an extra value here would be
 * a second, wider eligibility rule, so the list mirrors the database exactly.
 */
export const SETTLED_PAYMENT_STATUSES: readonly string[] = Object.freeze(["approved"]);

export function isPaymentSettled(paymentStatus: string | null): boolean {
  return paymentStatus === null || SETTLED_PAYMENT_STATUSES.includes(paymentStatus);
}

export function isConfirmed(row: AttendanceRow): boolean {
  return ATTENDANCE_CONFIRMED_STATUSES.includes(row.status);
}

export function isInactive(row: AttendanceRow): boolean {
  return ATTENDANCE_INACTIVE_STATUSES.includes(row.status);
}

/**
 * Attendance defaults to present: a registration with no attendance record is
 * checked in. Only an explicit `checked_in = false` record (organizer marked
 * the player absent) means "Not checked in". Shared by roster, QR and pairing.
 */
export function isPresent(checkin: { checked_in: boolean } | null | undefined): boolean {
  return checkin == null || checkin.checked_in !== false;
}

/** Phase 6.0 Sprint 3 — the badge a roster row shows at a glance. */
export type AttendanceState = "checked_in" | "cancelled" | "payment_pending" | "pending";

export function attendanceState(row: AttendanceRow): AttendanceState {
  if (row.checked_in) return "checked_in";
  if (isInactive(row)) return "cancelled";
  if (!isPaymentSettled(row.payment_status)) return "payment_pending";
  return "pending";
}

export const ATTENDANCE_STATE_LABELS: Readonly<Record<AttendanceState, string>> = Object.freeze({
  checked_in: "Checked in",
  cancelled: "Cancelled",
  payment_pending: "Payment pending",
  pending: "Pending",
});

/** Badge variants from the design system — no ad-hoc colours in the table. */
export const ATTENDANCE_STATE_VARIANTS: Readonly<
  Record<AttendanceState, "default" | "secondary" | "outline" | "destructive">
> = Object.freeze({
  checked_in: "default",
  cancelled: "destructive",
  payment_pending: "secondary",
  pending: "outline",
});

/**
 * Sprint 3 prepares bulk check-in: only rows that a manual check-in could
 * succeed for are selectable. The server still re-validates every write.
 */
export function isSelectable(row: AttendanceRow): boolean {
  return !row.checked_in && isConfirmed(row) && isPaymentSettled(row.payment_status);
}

export function selectableIds(rows: readonly AttendanceRow[]): string[] {
  return rows.filter(isSelectable).map((row) => row.registration_id);
}

/** A checked-in player can be selected for the reverse action (mark absent). */
export function isUndoSelectable(row: AttendanceRow): boolean {
  return row.checked_in;
}

/** Rows the desk may tick at all: pending players (check in) or checked-in (undo). */
export function isRowSelectable(row: AttendanceRow): boolean {
  return isSelectable(row) || isUndoSelectable(row);
}

export function rowSelectableIds(rows: readonly AttendanceRow[]): string[] {
  return rows.filter(isRowSelectable).map((row) => row.registration_id);
}

/** Pure selection toggle — kept here so Sprint 4 can reuse it untouched. */
export function toggleSelection(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Drops ids no longer eligible for check-in in the full refreshed roster. */
export function pruneSelection(
  selected: ReadonlySet<string>,
  rows: readonly AttendanceRow[],
): Set<string> {
  const allowed = new Set(selectableIds(rows));
  return new Set([...selected].filter((id) => allowed.has(id)));
}

export type AttendanceFilter = "all" | "pending" | "checked_in" | "cancelled";

export const ATTENDANCE_FILTER_LABELS: Readonly<Record<AttendanceFilter, string>> = Object.freeze({
  all: "All",
  pending: "Pending",
  checked_in: "Checked in",
  cancelled: "Cancelled",
});

export interface AttendanceQuery {
  /** Matches player name, registration number, phone or FIDE ID. */
  search: string;
  filter: AttendanceFilter;
  /** `null` means "every section". */
  section: string | null;
  /** `null` means "every category". */
  category: string | null;
}

export const EMPTY_ATTENDANCE_QUERY: AttendanceQuery = Object.freeze({
  search: "",
  filter: "all",
  section: null,
  category: null,
});

export interface AttendanceSummary {
  /** Every registration that is not cancelled/withdrawn/rejected. */
  registered: number;
  /** Approved (or already checked in) — eligible to play. */
  confirmed: number;
  checkedIn: number;
  /** Confirmed players still to arrive. */
  pending: number;
  /** checkedIn / confirmed, 0–100, rounded to one decimal. */
  attendancePercent: number;
}

export function summarizeAttendance(rows: readonly AttendanceRow[]): AttendanceSummary {
  let registered = 0;
  let confirmed = 0;
  let checkedIn = 0;

  for (const row of rows) {
    if (isInactive(row)) continue;
    registered += 1;
    if (isConfirmed(row)) confirmed += 1;
    if (row.checked_in) checkedIn += 1;
  }

  const pending = Math.max(confirmed - checkedIn, 0);
  const attendancePercent = confirmed === 0 ? 0 : Math.round((checkedIn / confirmed) * 1000) / 10;

  return { registered, confirmed, checkedIn, pending, attendancePercent };
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Digits only — phone matching must ignore spaces, dashes and country prefixes. */
function digits(value: string): string {
  return value.replace(/\D+/g, "");
}

export function matchesSearch(row: AttendanceRow, rawSearch: string): boolean {
  const search = normalize(rawSearch);
  if (search === "") return true;

  const haystack = [row.full_name, row.registration_number, row.fide_id, row.parent_name]
    .filter((value): value is string => typeof value === "string" && value !== "")
    .map(normalize);

  if (haystack.some((value) => value.includes(search))) return true;

  const searchDigits = digits(search);
  if (searchDigits.length >= 3 && row.phone) {
    return digits(row.phone).includes(searchDigits);
  }
  return false;
}

export function matchesFilter(row: AttendanceRow, filter: AttendanceFilter): boolean {
  switch (filter) {
    case "checked_in":
      return row.checked_in;
    case "pending":
      return !row.checked_in && !isInactive(row);
    case "cancelled":
      return isInactive(row);
    case "all":
    default:
      return true;
  }
}

export function filterAttendance(
  rows: readonly AttendanceRow[],
  query: AttendanceQuery,
): AttendanceRow[] {
  return rows.filter(
    (row) =>
      matchesFilter(row, query.filter) &&
      (query.section === null || row.section === query.section) &&
      (query.category === null || row.category === query.category) &&
      matchesSearch(row, query.search),
  );
}

/** Distinct, sorted facet values for the section / category selectors. */
export function facetValues(rows: readonly AttendanceRow[], key: "section" | "category"): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    const value = row[key];
    if (typeof value === "string" && value.trim() !== "") seen.add(value.trim());
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

/** Human-readable check-in timestamp; "—" when never checked in. */
export function formatCheckedInAt(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "short",
  });
}
