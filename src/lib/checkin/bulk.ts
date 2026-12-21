// Phase 6.0 Sprint 4 — bulk check-in planning and result folding (pure).
//
// Bulk is *not* a second check-in path: it is a batch of the exact same
// decision `evaluateScanCandidate` makes for a QR scan. This module only plans
// (what would the desk attempt?) and folds (what happened?). Every real
// eligibility rule still comes from `attendance.ts` / `scan.ts`, and the server
// re-validates each registration individually before writing.

import { isSelectable, type AttendanceRow, type CheckInMethod } from "@/lib/checkin/attendance";
import {
  eligibilityFailure,
  SCAN_ERROR_MESSAGES,
  type ScanFailureReason,
  type ScanPlayer,
} from "@/lib/checkin/scan";

/** Why a selected player was not written. */
export type BulkSkipReason = ScanFailureReason | "already_checked_in";

export const BULK_SKIP_LABELS: Readonly<Record<BulkSkipReason, string>> = Object.freeze({
  already_checked_in: "Already checked in",
  invalid_qr: "Invalid pass",
  unknown_token: "Registration not found",
  wrong_tournament: "Different tournament",
  not_confirmed: "Not confirmed",
  payment_pending: "Payment pending",
  cancelled: "Cancelled or withdrawn",
  network: "Network error",
});

export interface BulkSkip {
  registration_id: string;
  full_name: string;
  reason: BulkSkipReason;
}

/** What the confirmation dialog shows before anything is written. */
export interface BulkCheckInPlan {
  /** Every id the organizer selected, including ones we would skip. */
  selected: string[];
  /** Rows a check-in would be attempted for. */
  eligible: AttendanceRow[];
  skipped: BulkSkip[];
}

function skipReason(row: AttendanceRow): BulkSkipReason | null {
  if (row.checked_in) return "already_checked_in";
  return eligibilityFailure({ status: row.status, payment_status: row.payment_status });
}

/**
 * Splits the selection into "will attempt" and "will skip" using the shared
 * eligibility rules. The plan is advisory only — the server is authoritative.
 */
export function planBulkCheckIn(
  rows: readonly AttendanceRow[],
  selectedIds: ReadonlySet<string>,
): BulkCheckInPlan {
  const selected: string[] = [];
  const eligible: AttendanceRow[] = [];
  const skipped: BulkSkip[] = [];

  for (const row of rows) {
    if (!selectedIds.has(row.registration_id)) continue;
    selected.push(row.registration_id);

    if (isSelectable(row)) {
      eligible.push(row);
      continue;
    }
    skipped.push({
      registration_id: row.registration_id,
      full_name: row.full_name,
      reason: skipReason(row) ?? "not_confirmed",
    });
  }

  return { selected, eligible, skipped };
}

/** Per-registration outcome of a bulk write, returned by the server. */
export interface BulkCheckInResult {
  registration_id: string;
  full_name: string;
  status: "checked_in" | "already_checked_in" | "skipped";
  /** Present when `status` is not `checked_in`. */
  reason: BulkSkipReason | null;
  method: CheckInMethod | null;
}

export interface BulkCheckInSummary {
  requested: number;
  checkedIn: number;
  alreadyCheckedIn: number;
  skipped: number;
  /** Skip counts keyed by reason, for the result breakdown. */
  byReason: Record<string, number>;
}

/** Partial success is normal: fold results instead of failing the batch. */
export function summarizeBulkResults(results: readonly BulkCheckInResult[]): BulkCheckInSummary {
  const byReason: Record<string, number> = {};
  let checkedIn = 0;
  let alreadyCheckedIn = 0;
  let skipped = 0;

  for (const result of results) {
    if (result.status === "checked_in") {
      checkedIn += 1;
      continue;
    }
    if (result.status === "already_checked_in") alreadyCheckedIn += 1;
    else skipped += 1;

    const reason = result.reason ?? "not_confirmed";
    byReason[reason] = (byReason[reason] ?? 0) + 1;
  }

  return { requested: results.length, checkedIn, alreadyCheckedIn, skipped, byReason };
}

/** One-line toast copy: "38 checked in · 2 already in · 1 skipped". */
export function bulkSummaryMessage(summary: BulkCheckInSummary): string {
  const parts = [`${summary.checkedIn} checked in`];
  if (summary.alreadyCheckedIn > 0) parts.push(`${summary.alreadyCheckedIn} already in`);
  if (summary.skipped > 0) parts.push(`${summary.skipped} skipped`);
  return parts.join(" · ");
}

/** Undo keeps the attendance row (audit) and flips `checked_in` back to false. */
export type UndoOutcome =
  | { kind: "undone"; player: ScanPlayer; undone_at: string }
  | { kind: "error"; reason: ScanFailureReason; message: string };

/** Same message table as scanning — one vocabulary for every failure. */
export function undoError(reason: ScanFailureReason): UndoOutcome {
  return { kind: "error", reason, message: SCAN_ERROR_MESSAGES[reason] };
}
