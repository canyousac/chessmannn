import { describe, expect, it } from "vitest";
import {
  ORBITER_PERMISSIONS,
  decideTournamentAccess,
  effectiveOrbiterStatus,
  isAcademyAdmin,
  isOrbiter,
  isOrbiterAccessLive,
  orbiterCan,
} from "@/services/academy/academy-authorization";

const NOW = new Date("2026-08-12T12:00:00Z");

describe("academy roles", () => {
  it("treats owner and admin as academy admins", () => {
    expect(isAcademyAdmin("owner")).toBe(true);
    expect(isAcademyAdmin("admin")).toBe(true);
    expect(isAcademyAdmin("member")).toBe(false);
    expect(isAcademyAdmin("orbiter")).toBe(false);
    expect(isAcademyAdmin(null)).toBe(false);
  });

  it("keeps orbiter a distinct role", () => {
    expect(isOrbiter("orbiter")).toBe(true);
    expect(isOrbiter("admin")).toBe(false);
  });
});

describe("orbiter access lifecycle", () => {
  it("expires by wall clock even when stored status is active", () => {
    expect(
      effectiveOrbiterStatus({ status: "active", expiresAt: "2026-08-12T11:00:00Z" }, NOW),
    ).toBe("expired");
    expect(
      effectiveOrbiterStatus({ status: "active", expiresAt: "2026-08-12T13:00:00Z" }, NOW),
    ).toBe("active");
    expect(effectiveOrbiterStatus({ status: "active", expiresAt: null }, NOW)).toBe("active");
  });

  it("keeps revoked records revoked", () => {
    expect(effectiveOrbiterStatus({ status: "revoked", expiresAt: null }, NOW)).toBe("revoked");
    expect(isOrbiterAccessLive({ status: "revoked", expiresAt: null }, NOW)).toBe(false);
  });

  it("checks permissions only for live access", () => {
    const live = { status: "active" as const, expiresAt: null, permissions: ["checkin" as const] };
    expect(orbiterCan(live, "checkin", NOW)).toBe(true);
    expect(orbiterCan(live, "results", NOW)).toBe(false);
    expect(orbiterCan({ ...live, status: "revoked" }, "checkin", NOW)).toBe(false);
    expect(orbiterCan(null, "checkin", NOW)).toBe(false);
  });
});

describe("decideTournamentAccess", () => {
  const base = { permission: "checkin" as const };

  it("allows academy staff regardless of assignment", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      expect(
        decideTournamentAccess({ ...base, role, memberStatus: "active", access: null }, NOW),
      ).toEqual({ allowed: true, reason: "academy_staff" });
    }
  });

  it("denies non-members (cross-academy)", () => {
    expect(
      decideTournamentAccess({ ...base, role: null, memberStatus: null, access: null }, NOW).reason,
    ).toBe("not_a_member");
  });

  it("denies suspended membership", () => {
    expect(
      decideTournamentAccess(
        { ...base, role: "admin", memberStatus: "suspended", access: null },
        NOW,
      ).allowed,
    ).toBe(false);
  });

  it("requires an explicit assignment for arbiters", () => {
    expect(
      decideTournamentAccess(
        { ...base, role: "orbiter", memberStatus: "active", access: null },
        NOW,
      ).reason,
    ).toBe("no_assignment");
  });

  it("denies expired, revoked and unpermitted assignments", () => {
    expect(
      decideTournamentAccess(
        {
          ...base,
          role: "orbiter",
          memberStatus: "active",
          access: { status: "active", expiresAt: "2026-08-01T00:00:00Z", permissions: ["checkin"] },
        },
        NOW,
      ).reason,
    ).toBe("assignment_expired");
    expect(
      decideTournamentAccess(
        {
          ...base,
          role: "orbiter",
          memberStatus: "active",
          access: { status: "revoked", expiresAt: null, permissions: ["checkin"] },
        },
        NOW,
      ).reason,
    ).toBe("assignment_revoked");
    expect(
      decideTournamentAccess(
        {
          ...base,
          role: "orbiter",
          memberStatus: "active",
          access: { status: "active", expiresAt: null, permissions: ["results"] },
        },
        NOW,
      ).reason,
    ).toBe("missing_permission");
  });

  it("allows a live, permitted orbiter assignment", () => {
    expect(
      decideTournamentAccess(
        {
          ...base,
          role: "orbiter",
          memberStatus: "active",
          access: { status: "active", expiresAt: "2026-09-01T00:00:00Z", permissions: ["checkin"] },
        },
        NOW,
      ),
    ).toEqual({ allowed: true, reason: "orbiter_permission" });
  });

  it("covers every tournament function surface", () => {
    expect(ORBITER_PERMISSIONS).toContain("playoff");
    expect(new Set(ORBITER_PERMISSIONS).size).toBe(ORBITER_PERMISSIONS.length);
  });
});
