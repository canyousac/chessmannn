// Registration Center directory (Phase 1) — landing page derivations and the
// navigation contract. Pure logic only; no registration behaviour is tested
// here because none was added.

import { describe, expect, it } from "vitest";

import {
  DIRECTORY_STATUS_LABELS,
  filterDirectory,
  formatDirectoryAmount,
  summarizeDirectory,
  type RegistrationDirectoryRow,
} from "@/lib/registration/directory";
import { ORGANIZATION_NAV, ACCOUNT_NAV, PAYMENTS_NAV } from "@/components/layout/WorkspaceSidebar";

const rows: RegistrationDirectoryRow[] = [
  {
    tournament_id: "a",
    tournament_name: "Rapid U9",
    slug: "rapid-u9",
    form_status: "published",
    registrations: 5,
    pending: 2,
    collected: 800,
    currency: "INR",
  },
  {
    tournament_id: "b",
    tournament_name: "Weekend Blitz",
    slug: "weekend-blitz",
    form_status: "closed",
    registrations: 32,
    pending: 0,
    collected: 12800,
    currency: "INR",
  },
];

describe("registration directory", () => {
  it("lists every registration-enabled tournament by default", () => {
    expect(filterDirectory(rows, "")).toHaveLength(2);
  });

  it("searches on name and slug", () => {
    expect(filterDirectory(rows, "blitz").map((r) => r.slug)).toEqual(["weekend-blitz"]);
    expect(filterDirectory(rows, "rapid-u9").map((r) => r.slug)).toEqual(["rapid-u9"]);
    expect(filterDirectory(rows, "zzz")).toEqual([]);
  });

  it("totals registrations and collected fees", () => {
    expect(summarizeDirectory(rows)).toEqual({
      tournaments: 2,
      registrations: 37,
      pending: 2,
      collected: 13600,
    });
  });

  it("labels form status for organizers", () => {
    expect(DIRECTORY_STATUS_LABELS.published).toBe("Open");
    expect(DIRECTORY_STATUS_LABELS.closed).toBe("Closed");
  });

  it("formats currency without cents", () => {
    expect(formatDirectoryAmount(800, "INR")).toContain("800");
    expect(formatDirectoryAmount(12800, "INR")).toContain("12,800");
  });
});

describe("sidebar navigation", () => {
  it("exposes Registrations as a top-level organization navigation item", () => {
    const labels = ORGANIZATION_NAV.map((item) => item.label);
    expect(labels).toEqual(["Tournaments", "Registrations", "Clubs", "Notifications"]);
    expect(ORGANIZATION_NAV.some((i) => i.to === "/registrations")).toBe(true);
    // The legacy organization-level Registration Center is gone.
    expect(ORGANIZATION_NAV.some((i) => i.to === "/registration-center")).toBe(false);
  });

  it("places Payments outside the bottom account navigation", () => {
    expect(PAYMENTS_NAV.map((i) => i.label)).toEqual(["Payments"]);
    expect(ACCOUNT_NAV.map((i) => i.label)).toEqual(["Settings"]);
  });
});
