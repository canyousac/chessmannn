// Phase 6.1 — pure roster derivations for the check-in console.

import { describe, expect, it } from "vitest";

import type { AttendanceRow } from "@/lib/checkin/attendance";
import type { RegistrationStatus } from "@/services/registration/registration.types";
import {
  consoleSubtitle,
  initials,
  pageTokens,
  paginate,
  sortRoster,
  statusTabs,
} from "@/lib/checkin/roster";

function row(overrides: Partial<AttendanceRow> = {}): AttendanceRow {
  return {
    registration_id: crypto.randomUUID(),
    full_name: "Ada Lovelace",
    registration_number: "REG-1001",
    email: null,
    parent_name: null,
    phone: null,
    fide_id: null,
    rating: null,
    section: null,
    category: null,
    status: "approved" as RegistrationStatus,
    payment_status: "approved",
    checked_in: false,
    checked_in_at: null,
    checked_in_by: null,
    method: null,
    ...overrides,
  };
}

describe("roster sorting", () => {
  it("sorts by player name", () => {
    const rows = [row({ full_name: "Zoe" }), row({ full_name: "Ada" })];
    expect(sortRoster(rows, "name").map((r) => r.full_name)).toEqual(["Ada", "Zoe"]);
  });

  it("sorts by registration id", () => {
    const rows = [
      row({ registration_number: "REG-1002" }),
      row({ registration_number: "REG-1001" }),
    ];
    expect(sortRoster(rows, "registration")[0]?.registration_number).toBe("REG-1001");
  });

  it("sorts checked-in players by most recent arrival, pending last", () => {
    const rows = [
      row({ full_name: "Pending" }),
      row({ full_name: "Early", checked_in: true, checked_in_at: "2026-08-24T09:00:00Z" }),
      row({ full_name: "Late", checked_in: true, checked_in_at: "2026-08-24T09:18:00Z" }),
    ];
    expect(sortRoster(rows, "checked_in_at").map((r) => r.full_name)).toEqual([
      "Late",
      "Early",
      "Pending",
    ]);
  });

  it("sorts by status with pending first", () => {
    const rows = [
      row({ full_name: "In", checked_in: true }),
      row({ full_name: "Out", status: "cancelled" as RegistrationStatus }),
      row({ full_name: "Waiting" }),
    ];
    expect(sortRoster(rows, "status").map((r) => r.full_name)).toEqual(["Waiting", "In", "Out"]);
  });
});

describe("pagination", () => {
  const rows = Array.from({ length: 23 }, (_, i) => row({ full_name: `P${i}` }));

  it("slices a page and reports real ranges", () => {
    const page = paginate(rows, 1, 10);
    expect(page.items).toHaveLength(10);
    expect([page.from, page.to, page.total, page.pageCount]).toEqual([1, 10, 23, 3]);
  });

  it("clamps out-of-range pages", () => {
    expect(paginate(rows, 99, 10).page).toBe(3);
    expect(paginate(rows, 0, 10).page).toBe(1);
  });

  it("reports an empty page for an empty roster", () => {
    expect(paginate([], 1, 10)).toMatchObject({ from: 0, to: 0, total: 0, pageCount: 1 });
  });

  it("builds compact page tokens with ellipses", () => {
    expect(pageTokens(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageTokens(1, 32)).toEqual([1, 2, null, 32]);
    expect(pageTokens(16, 32)).toEqual([1, null, 15, 16, 17, null, 32]);
  });
});

describe("status tabs", () => {
  it("counts from the loaded roster only", () => {
    const rows = [
      row({ checked_in: true }),
      row({ checked_in: true }),
      row(),
      row({ status: "cancelled" as RegistrationStatus }),
    ];
    expect(statusTabs(rows)).toEqual([
      { filter: "all", label: "All", count: 4 },
      { filter: "checked_in", label: "Checked in", count: 2 },
      { filter: "pending", label: "Pending", count: 1 },
      { filter: "cancelled", label: "Cancelled", count: 1 },
    ]);
  });
});

describe("presentation helpers", () => {
  it("builds avatar initials", () => {
    expect(initials("Arjun Kumar")).toBe("AK");
    expect(initials("Priya")).toBe("P");
    expect(initials("   ")).toBe("?");
  });

  it("builds the round • date subtitle and omits missing parts", () => {
    expect(consoleSubtitle(1, "2026-08-24")).toContain("Round 1 • ");
    expect(consoleSubtitle(null, null)).toBe("");
    expect(consoleSubtitle(2, "not-a-date")).toBe("Round 2");
  });
});
