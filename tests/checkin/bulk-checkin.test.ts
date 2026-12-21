// Phase 6.0 Sprint 4 — bulk planning, result folding and the audit timeline.
//
// These lock the sprint invariant: bulk is a batch of the *same* decision QR
// and manual check-in make. No second eligibility rule set exists.

import { describe, expect, it } from "vitest";

import type { AttendanceRow } from "@/lib/checkin/attendance";
import {
  bulkSummaryMessage,
  planBulkCheckIn,
  summarizeBulkResults,
  undoError,
  type BulkCheckInResult,
} from "@/lib/checkin/bulk";
import { eligibilityFailure } from "@/lib/checkin/scan";
import { buildAttendanceTimeline, timelineFromRows } from "@/lib/checkin/timeline";
import type { RegistrationStatus } from "@/services/registration/registration.types";

let seq = 0;
function row(overrides: Partial<AttendanceRow> = {}): AttendanceRow {
  seq += 1;
  return {
    registration_id: `reg-${seq}`,
    full_name: `Player ${seq}`,
    registration_number: `CM-000${seq}`,
    email: null,
    parent_name: null,
    phone: null,
    fide_id: null,
    rating: 1500,
    section: "Open",
    category: "U-18",
    status: "approved" as RegistrationStatus,
    payment_status: "approved",
    checked_in: false,
    checked_in_at: null,
    checked_in_by: null,
    method: null,
    ...overrides,
  };
}

describe("planBulkCheckIn", () => {
  it("splits the selection into eligible and skipped using the shared rules", () => {
    const ready = row();
    const done = row({ checked_in: true, method: "qr", checked_in_at: "2026-03-01T08:00:00Z" });
    const unpaid = row({ payment_status: "pending" });
    const cancelled = row({ status: "cancelled" as RegistrationStatus });
    const unselected = row();

    const plan = planBulkCheckIn(
      [ready, done, unpaid, cancelled, unselected],
      new Set([
        ready.registration_id,
        done.registration_id,
        unpaid.registration_id,
        cancelled.registration_id,
      ]),
    );

    expect(plan.selected).toHaveLength(4);
    expect(plan.eligible.map((r) => r.registration_id)).toEqual([ready.registration_id]);
    expect(plan.skipped.map((s) => s.reason).sort()).toEqual([
      "already_checked_in",
      "cancelled",
      "payment_pending",
    ]);
  });

  it("reuses eligibilityFailure so bulk can never diverge from QR", () => {
    const unpaid = row({ payment_status: "submitted" });
    const plan = planBulkCheckIn([unpaid], new Set([unpaid.registration_id]));

    expect(plan.skipped[0]!.reason).toBe(
      eligibilityFailure({ status: unpaid.status, payment_status: unpaid.payment_status }),
    );
  });

  it("is empty when nothing is selected", () => {
    const plan = planBulkCheckIn([row(), row()], new Set<string>());
    expect(plan.selected).toEqual([]);
    expect(plan.eligible).toEqual([]);
    expect(plan.skipped).toEqual([]);
  });
});

describe("summarizeBulkResults", () => {
  function result(overrides: Partial<BulkCheckInResult>): BulkCheckInResult {
    return {
      registration_id: "reg",
      full_name: "Player",
      status: "checked_in",
      reason: null,
      method: "manual",
      ...overrides,
    };
  }

  it("folds a partial success instead of aborting", () => {
    const results = [
      ...Array.from({ length: 38 }, (_, i) => result({ registration_id: `ok-${i}` })),
      result({
        registration_id: "dup-1",
        status: "already_checked_in",
        reason: "already_checked_in",
      }),
      result({
        registration_id: "dup-2",
        status: "already_checked_in",
        reason: "already_checked_in",
      }),
      result({ registration_id: "pay-1", status: "skipped", reason: "payment_pending" }),
    ];

    const summary = summarizeBulkResults(results);

    expect(summary).toMatchObject({
      requested: 41,
      checkedIn: 38,
      alreadyCheckedIn: 2,
      skipped: 1,
    });
    expect(summary.byReason).toEqual({ already_checked_in: 2, payment_pending: 1 });
    expect(bulkSummaryMessage(summary)).toBe("38 checked in · 2 already in · 1 skipped");
  });

  it("counts duplicates separately from failures", () => {
    const summary = summarizeBulkResults([
      result({ status: "already_checked_in", reason: "already_checked_in" }),
    ]);
    expect(summary.checkedIn).toBe(0);
    expect(summary.alreadyCheckedIn).toBe(1);
    expect(summary.skipped).toBe(0);
    expect(bulkSummaryMessage(summary)).toBe("0 checked in · 1 already in");
  });

  it("handles an empty batch", () => {
    expect(summarizeBulkResults([])).toMatchObject({ requested: 0, checkedIn: 0 });
  });
});

describe("undoError", () => {
  it("shares the scan error vocabulary", () => {
    const outcome = undoError("wrong_tournament");
    expect(outcome.kind).toBe("error");
    if (outcome.kind === "error") expect(outcome.message).toContain("different tournament");
  });
});

describe("attendance timeline", () => {
  const checkedIn = row({
    full_name: "Ada Lovelace",
    checked_in: true,
    checked_in_at: "2026-03-01T08:00:00.000Z",
    method: "qr",
  });
  const later = row({
    full_name: "Bobby Fischer",
    checked_in: true,
    checked_in_at: "2026-03-01T09:00:00.000Z",
    method: "manual",
  });

  it("lists persisted check-ins newest first and ignores pending players", () => {
    const events = timelineFromRows([checkedIn, later, row()]);
    expect(events.map((e) => e.label)).toEqual(["Bobby Fischer", "Ada Lovelace"]);
    expect(events[0]!.method).toBe("manual");
  });

  it("merges session events (bulk, undo) with persisted rows in time order", () => {
    const events = buildAttendanceTimeline(
      [checkedIn, later],
      [
        {
          id: "undo:x",
          kind: "undo",
          at: "2026-03-01T10:00:00.000Z",
          label: "Carl Carlsen",
          method: null,
          detail: "Check-in reversed",
        },
        {
          id: "bulk:y",
          kind: "bulk_check_in",
          at: "2026-03-01T08:30:00.000Z",
          label: "Bulk check-in · 5 players",
          method: "manual",
          detail: "1 already in · 0 skipped",
        },
      ],
    );

    expect(events.map((e) => e.kind)).toEqual(["undo", "check_in", "bulk_check_in", "check_in"]);
  });

  it("caps the list", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      row({
        checked_in: true,
        checked_in_at: `2026-03-01T08:${String(i).padStart(2, "0")}:00.000Z`,
        method: "manual",
      }),
    );
    expect(buildAttendanceTimeline(many)).toHaveLength(12);
  });
});
