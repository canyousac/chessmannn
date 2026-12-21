// Phase 6.0 Sprint 4 — attendance audit timeline (pure).
//
// Two sources, one ordered list:
//   * persisted facts from `registration_checkins` (already on every roster row)
//   * session events the desk just performed (bulk batches, undo)
// No new attendance model: session events are ephemeral UI history, the roster
// rows remain the source of truth for who is currently checked in.

import {
  CHECK_IN_METHOD_LABELS,
  type AttendanceRow,
  type CheckInMethod,
} from "@/lib/checkin/attendance";

export type AttendanceEventKind = "check_in" | "bulk_check_in" | "undo";

export interface AttendanceEvent {
  id: string;
  kind: AttendanceEventKind;
  /** ISO timestamp. */
  at: string;
  /** Player name, or a batch label for bulk events. */
  label: string;
  method: CheckInMethod | null;
  /** Optional secondary line (batch counts, skip reasons). */
  detail: string | null;
}

export const ATTENDANCE_EVENT_LABELS: Readonly<Record<AttendanceEventKind, string>> = Object.freeze(
  {
    check_in: "Check-in",
    bulk_check_in: "Bulk check-in",
    undo: "Undo",
  },
);

export function methodLabel(method: CheckInMethod | null): string {
  return method === null ? "—" : CHECK_IN_METHOD_LABELS[method];
}

/** Persisted check-ins, newest first. */
export function timelineFromRows(rows: readonly AttendanceRow[]): AttendanceEvent[] {
  return rows
    .filter((row) => row.checked_in && row.checked_in_at !== null)
    .map((row) => ({
      id: `row:${row.registration_id}`,
      kind: "check_in" as const,
      at: row.checked_in_at as string,
      label: row.full_name,
      method: row.method,
      detail: row.registration_number,
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

export const TIMELINE_LIMIT = 12;

/**
 * Session events win over the persisted row for the same registration so an
 * undo performed a second ago is not shadowed by a stale roster snapshot.
 */
export function buildAttendanceTimeline(
  rows: readonly AttendanceRow[],
  sessionEvents: readonly AttendanceEvent[] = [],
  limit: number = TIMELINE_LIMIT,
): AttendanceEvent[] {
  const seen = new Set(sessionEvents.map((event) => event.id));
  const persisted = timelineFromRows(rows).filter((event) => !seen.has(event.id));

  return [...sessionEvents, ...persisted].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}
