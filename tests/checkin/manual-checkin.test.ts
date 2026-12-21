// Phase 6.0 Sprint 3 — manual search, selection and attendance badges.
//
// These lock the invariant the sprint is built on: manual check-in reuses the
// QR validation pipeline verbatim, so eligibility can never diverge.

import { describe, expect, it } from "vitest";

import {
  ATTENDANCE_STATE_LABELS,
  attendanceState,
  isPaymentSettled,
  isSelectable,
  matchesSearch,
  pruneSelection,
  selectableIds,
  toggleSelection,
  type AttendanceRow,
} from "@/lib/checkin/attendance";
import { eligibilityFailure, evaluateScanCandidate } from "@/lib/checkin/scan";
import type { RegistrationStatus } from "@/services/registration/registration.types";

function row(overrides: Partial<AttendanceRow> = {}): AttendanceRow {
  return {
    registration_id: crypto.randomUUID(),
    full_name: "Ada Lovelace",
    registration_number: "CM-0001",
    email: "ada@example.com",
    parent_name: "Byron Lovelace",
    phone: "+91 98765 43210",
    fide_id: "1234567",
    rating: 1820,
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

describe("search filtering", () => {
  it("matches registration number, name, parent name, phone and FIDE id", () => {
    const player = row();

    expect(matchesSearch(player, "cm-0001")).toBe(true);
    expect(matchesSearch(player, "lovelace")).toBe(true);
    expect(matchesSearch(player, "byron")).toBe(true);
    expect(matchesSearch(player, "9876543")).toBe(true);
    expect(matchesSearch(player, "1234567")).toBe(true);
    expect(matchesSearch(player, "kasparov")).toBe(false);
  });

  it("returns every row for an empty search", () => {
    expect(matchesSearch(row({ parent_name: null }), "   ")).toBe(true);
  });
});

describe("attendance indicators", () => {
  it("labels pending, checked in, payment pending and cancelled", () => {
    expect(attendanceState(row())).toBe("pending");
    expect(attendanceState(row({ checked_in: true }))).toBe("checked_in");
    expect(attendanceState(row({ payment_status: "pending" }))).toBe("payment_pending");
    expect(attendanceState(row({ status: "cancelled" as RegistrationStatus }))).toBe("cancelled");
  });

  it("keeps a checked-in row checked in even when it was later cancelled", () => {
    expect(
      attendanceState(row({ checked_in: true, status: "cancelled" as RegistrationStatus })),
    ).toBe("checked_in");
  });

  it("exposes a label for every state", () => {
    expect(ATTENDANCE_STATE_LABELS[attendanceState(row())]).toBe("Pending");
  });

  it("treats free entries as settled and every non-approved state as unsettled", () => {
    expect(isPaymentSettled(null)).toBe(true);
    expect(isPaymentSettled("approved")).toBe(true);
    expect(isPaymentSettled("submitted")).toBe(false);
    expect(isPaymentSettled("pending_verification")).toBe(false);
    expect(isPaymentSettled("rejected")).toBe(false);
  });
});

describe("row eligibility (disabled rows)", () => {
  it("disables already checked-in, unconfirmed, unpaid and cancelled rows", () => {
    expect(isSelectable(row())).toBe(true);
    expect(isSelectable(row({ checked_in: true }))).toBe(false);
    expect(isSelectable(row({ status: "pending" as RegistrationStatus }))).toBe(false);
    expect(isSelectable(row({ status: "cancelled" as RegistrationStatus }))).toBe(false);
    expect(isSelectable(row({ payment_status: "pending" }))).toBe(false);
  });
});

describe("bulk selection state (Sprint 4 groundwork)", () => {
  it("toggles ids on and off without mutating the input", () => {
    const initial = new Set<string>();
    const added = toggleSelection(initial, "a");

    expect(initial.size).toBe(0);
    expect([...added]).toEqual(["a"]);
    expect([...toggleSelection(added, "a")]).toEqual([]);
  });

  it("only offers selectable rows and prunes ineligible ones", () => {
    const eligible = row();
    const done = row({ checked_in: true });

    expect(selectableIds([eligible, done])).toEqual([eligible.registration_id]);

    const selected = new Set([eligible.registration_id, done.registration_id]);
    expect([...pruneSelection(selected, [eligible, done])]).toEqual([eligible.registration_id]);
  });
});

describe("validation reuse between QR and manual check-in", () => {
  const player = {
    registration_id: "33333333-3333-4333-8333-333333333333",
    full_name: "Ada Lovelace",
    status: "approved" as RegistrationStatus,
  };
  const tournamentId = "11111111-1111-4111-8111-111111111111";

  function candidate(overrides: Record<string, unknown> = {}) {
    return {
      player: { ...player },
      tournament_id: tournamentId,
      payment_status: "approved" as string | null,
      attendance: null,
      checked_in: false,
      ...overrides,
    };
  }

  it("uses one shared eligibility rule for both entry methods", () => {
    expect(
      eligibilityFailure({ status: "approved" as RegistrationStatus, payment_status: null }),
    ).toBeNull();
    expect(
      eligibilityFailure({ status: "pending" as RegistrationStatus, payment_status: "approved" }),
    ).toBe("not_confirmed");
    expect(
      eligibilityFailure({ status: "cancelled" as RegistrationStatus, payment_status: "approved" }),
    ).toBe("cancelled");
    expect(
      eligibilityFailure({ status: "approved" as RegistrationStatus, payment_status: "pending" }),
    ).toBe("payment_pending");
  });

  it("scan evaluation agrees with the shared rule for every rejection", () => {
    for (const status of ["pending", "cancelled", "approved"] as RegistrationStatus[]) {
      for (const payment of ["approved", "pending", null]) {
        const outcome = evaluateScanCandidate(
          candidate({ player: { ...player, status }, payment_status: payment }),
          tournamentId,
        );
        const failure = eligibilityFailure({ status, payment_status: payment });
        if (failure === null) {
          expect(outcome.kind).toBe("ready");
        } else {
          expect(outcome).toMatchObject({ kind: "error", reason: failure });
        }
      }
    }
  });

  it("flags a duplicate rather than checking the player in twice", () => {
    const outcome = evaluateScanCandidate(
      candidate({
        checked_in: true,
        attendance: {
          checked_in_at: "2026-03-01T08:00:00Z",
          checked_in_by_self: true,
          method: "manual" as const,
        },
      }),
      tournamentId,
    );

    expect(outcome.kind).toBe("already_checked_in");
  });
});
