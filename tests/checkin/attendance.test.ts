import { describe, expect, it } from "vitest";

import {
  facetValues,
  filterAttendance,
  matchesSearch,
  summarizeAttendance,
  type AttendanceRow,
} from "@/lib/checkin/attendance";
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

describe("summarizeAttendance", () => {
  it("counts registered, confirmed, checked in and pending", () => {
    const summary = summarizeAttendance([
      row({ status: "approved", checked_in: true }),
      row({ status: "approved" }),
      row({ status: "pending" }),
      row({ status: "cancelled" }),
    ]);

    expect(summary).toEqual({
      registered: 3,
      confirmed: 2,
      checkedIn: 1,
      pending: 1,
      attendancePercent: 50,
    });
  });

  it("reports zero attendance when nobody is confirmed", () => {
    expect(summarizeAttendance([row({ status: "pending" })]).attendancePercent).toBe(0);
  });

  it("rounds the attendance percentage to one decimal", () => {
    const rows = [
      row({ status: "approved", checked_in: true }),
      row({ status: "approved" }),
      row({ status: "approved" }),
    ];
    expect(summarizeAttendance(rows).attendancePercent).toBe(33.3);
  });
});

describe("matchesSearch", () => {
  const player = row();

  it("matches name, registration number and FIDE ID case-insensitively", () => {
    expect(matchesSearch(player, "ada")).toBe(true);
    expect(matchesSearch(player, "cm-0001")).toBe(true);
    expect(matchesSearch(player, "1234567")).toBe(true);
  });

  it("matches a phone number regardless of formatting", () => {
    expect(matchesSearch(player, "9876543210")).toBe(true);
    expect(matchesSearch(player, "98765-43210")).toBe(true);
  });

  it("returns every row for an empty search", () => {
    expect(matchesSearch(player, "   ")).toBe(true);
  });

  it("rejects a non-match", () => {
    expect(matchesSearch(player, "magnus")).toBe(false);
  });
});

describe("filterAttendance", () => {
  const rows = [
    row({ full_name: "Arrived", status: "approved", checked_in: true }),
    row({ full_name: "Waiting", status: "approved", section: "Under 1600" }),
    row({ full_name: "Gone", status: "cancelled" }),
  ];

  it("filters by attendance state", () => {
    const pending = filterAttendance(rows, {
      search: "",
      filter: "pending",
      section: null,
      category: null,
    });
    expect(pending.map((r) => r.full_name)).toEqual(["Waiting"]);

    const cancelled = filterAttendance(rows, {
      search: "",
      filter: "cancelled",
      section: null,
      category: null,
    });
    expect(cancelled.map((r) => r.full_name)).toEqual(["Gone"]);
  });

  it("combines section filter with search", () => {
    const result = filterAttendance(rows, {
      search: "wait",
      filter: "all",
      section: "Under 1600",
      category: null,
    });
    expect(result).toHaveLength(1);
  });
});

describe("facetValues", () => {
  it("returns distinct sorted values and skips blanks", () => {
    const rows = [
      row({ section: "Open" }),
      row({ section: "Under 1600" }),
      row({ section: "Open" }),
      row({ section: null }),
    ];
    expect(facetValues(rows, "section")).toEqual(["Open", "Under 1600"]);
  });
});
