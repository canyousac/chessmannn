import { describe, expect, it } from "vitest";
import {
  ORBITER_WRITABLE_PERMISSIONS,
  TOURNAMENT_OPERATIONS,
  decideOperationAccess,
  operationDeniedMessage,
  type TournamentOperation,
} from "@/services/academy/operation-authorization";
import { ORBITER_PERMISSIONS } from "@/services/academy/academy-authorization";

const NOW = new Date("2026-08-12T12:00:00Z");
const live = (permissions: (typeof ORBITER_PERMISSIONS)[number][]) => ({
  status: "active" as const,
  expiresAt: "2026-09-01T00:00:00Z",
  permissions,
});

const orbiter = (
  operation: TournamentOperation,
  permissions: (typeof ORBITER_PERMISSIONS)[number][],
) =>
  decideOperationAccess(
    { role: "orbiter", memberStatus: "active", access: live(permissions), operation },
    NOW,
  );

describe("operation catalog", () => {
  it("maps every operation to a real orbiter permission", () => {
    for (const [name, spec] of Object.entries(TOURNAMENT_OPERATIONS)) {
      expect(ORBITER_PERMISSIONS, name).toContain(spec.permission);
      expect(typeof spec.mutation).toBe("boolean");
    }
  });

  it("covers every module with at least one operation", () => {
    const covered = new Set(Object.values(TOURNAMENT_OPERATIONS).map((s) => s.permission));
    for (const permission of ORBITER_PERMISSIONS) expect(covered).toContain(permission);
  });

  it("declares only operational modules as orbiter-writable", () => {
    expect([...ORBITER_WRITABLE_PERMISSIONS].sort()).toEqual([
      "checkin",
      "playoff",
      "results",
      "rounds",
    ]);
  });
});

describe("staff access", () => {
  it("allows academy staff every operation", () => {
    for (const operation of Object.keys(TOURNAMENT_OPERATIONS) as TournamentOperation[]) {
      for (const role of ["owner", "admin", "member"] as const) {
        const decision = decideOperationAccess(
          { role, memberStatus: "active", access: null, operation },
          NOW,
        );
        expect(decision.allowed, `${role}:${operation}`).toBe(true);
        expect(decision.reason).toBe("academy_staff");
      }
    }
  });

  it("denies non-members and suspended members", () => {
    expect(
      decideOperationAccess(
        { role: null, memberStatus: null, access: null, operation: "checkin.mark" },
        NOW,
      ).reason,
    ).toBe("not_a_member");
    expect(
      decideOperationAccess(
        { role: "admin", memberStatus: "suspended", access: null, operation: "checkin.mark" },
        NOW,
      ).allowed,
    ).toBe(false);
  });
});

describe("orbiter operation access", () => {
  it("grants only the operations of the granted module", () => {
    expect(orbiter("checkin.mark", ["checkin"]).allowed).toBe(true);
    expect(orbiter("checkin.undo", ["checkin"]).allowed).toBe(true);
    expect(orbiter("results.record", ["checkin"]).allowed).toBe(false);
    expect(orbiter("rounds.generate", ["checkin"]).allowed).toBe(false);
    expect(orbiter("playoff.recordResult", ["checkin"]).reason).toBe("missing_permission");
  });

  it("allows writes in operational modules", () => {
    expect(orbiter("rounds.publish", ["rounds"]).allowed).toBe(true);
    expect(orbiter("rounds.unlock", ["rounds"]).allowed).toBe(true);
    expect(orbiter("results.clear", ["results"]).allowed).toBe(true);
    expect(orbiter("playoff.reset", ["playoff"]).allowed).toBe(true);
  });

  it("keeps read-only modules read-only even when granted", () => {
    expect(orbiter("players.read", ["players"]).allowed).toBe(true);
    expect(orbiter("players.enroll", ["players"]).allowed).toBe(false);
    expect(orbiter("players.unenroll", ["players"]).reason).toBe("missing_permission");
    expect(orbiter("players.seed", ["players"]).allowed).toBe(false);
    expect(orbiter("standings.read", ["standings"]).allowed).toBe(true);
    expect(orbiter("overview.read", ["overview"]).allowed).toBe(true);
    expect(orbiter("overview.update", ["overview"]).allowed).toBe(false);
  });

  it("requires an assignment, and honours expiry and revocation", () => {
    expect(
      decideOperationAccess(
        { role: "orbiter", memberStatus: "active", access: null, operation: "checkin.mark" },
        NOW,
      ).reason,
    ).toBe("no_assignment");
    expect(
      decideOperationAccess(
        {
          role: "orbiter",
          memberStatus: "active",
          access: { status: "active", expiresAt: "2026-08-01T00:00:00Z", permissions: ["checkin"] },
          operation: "checkin.mark",
        },
        NOW,
      ).reason,
    ).toBe("assignment_expired");
    expect(
      decideOperationAccess(
        {
          role: "orbiter",
          memberStatus: "active",
          access: { status: "revoked", expiresAt: null, permissions: ["checkin"] },
          operation: "checkin.read",
        },
        NOW,
      ).reason,
    ).toBe("assignment_revoked");
  });

  it("reports the mutation flag and a human message on denial", () => {
    const denied = orbiter("results.record", ["standings"]);
    expect(denied.mutation).toBe(true);
    expect(denied.permission).toBe("results");
    expect(operationDeniedMessage(denied)).toMatch(/^Forbidden: /);
  });
});
