import { describe, expect, it } from "vitest";
import { minimalWorkspaceNav } from "@/services/academy/academy-authorization";
import { organizationNavFor } from "@/components/layout/WorkspaceSidebar";

const labels = (minimal: boolean) => organizationNavFor(minimal).map((i) => i.label);

describe("workspace nav while organization resolves", () => {
  it("shows only Tournaments before the organization loads", () => {
    expect(minimalWorkspaceNav(null)).toBe(true);
    expect(labels(minimalWorkspaceNav(null))).toEqual(["Tournaments"]);
  });
  it("keeps Arbiters on Tournaments only", () => {
    expect(minimalWorkspaceNav({ role: "orbiter" })).toBe(true);
  });
  it("gives academy staff the full navigation once resolved", () => {
    expect(minimalWorkspaceNav({ role: "owner" })).toBe(false);
    expect(labels(false)).toContain("Registrations");
  });
});

describe("orbiter home academy", () => {
  it("an Arbiter whose own membership is an academy role keeps the full menu", () => {
    // Home-academy status comes from the user's own membership row, not from
    // cross-org Arbiter grants in host organizations.
    for (const role of ["owner", "admin", "member"] as const) {
      expect(minimalWorkspaceNav({ role })).toBe(false);
    }
  });
});
