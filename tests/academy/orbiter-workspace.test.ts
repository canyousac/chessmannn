import { describe, expect, it } from "vitest";
import {
  ORBITER_MODULE_SLUGS,
  buildOrbiterNav,
  decideOrbiterLanding,
  decideOrbiterModule,
  findWorkspaceTournament,
  liveOrbiterTournaments,
  moduleSlugFor,
  permissionForModuleSlug,
  type OrbiterWorkspaceTournament,
} from "@/services/academy/orbiter-workspace";
import { ORBITER_PERMISSIONS } from "@/services/academy/academy-authorization";

const NOW = new Date("2026-03-01T12:00:00Z");

function tournament(over: Partial<OrbiterWorkspaceTournament> = {}): OrbiterWorkspaceTournament {
  return {
    id: "t1",
    name: "Spring Open",
    slug: "spring-open",
    status: "active",
    permissions: ["overview", "checkin"],
    expiresAt: null,
    accessStatus: "active",
    ...over,
  };
}

describe("orbiter module slugs", () => {
  it("maps every permission to a unique slug and back", () => {
    const slugs = ORBITER_PERMISSIONS.map(moduleSlugFor);
    expect(new Set(slugs).size).toBe(ORBITER_PERMISSIONS.length);
    for (const permission of ORBITER_PERMISSIONS) {
      expect(permissionForModuleSlug(moduleSlugFor(permission))).toBe(permission);
    }
  });

  it("rejects unknown slugs, including admin-only areas", () => {
    expect(permissionForModuleSlug("settings")).toBeNull();
    expect(permissionForModuleSlug("registration")).toBeNull();
    expect(permissionForModuleSlug("")).toBeNull();
    expect(permissionForModuleSlug("Overview")).toBeNull();
  });

  it("uses check-in as the URL for the checkin permission", () => {
    expect(ORBITER_MODULE_SLUGS.checkin).toBe("check-in");
  });
});

describe("buildOrbiterNav", () => {
  it("shows only granted modules, in canonical order", () => {
    const nav = buildOrbiterNav(["results", "overview", "rounds"]);
    expect(nav.map((n) => n.permission)).toEqual(["overview", "rounds", "results"]);
  });

  it("returns nothing for an empty permission set", () => {
    expect(buildOrbiterNav([])).toEqual([]);
  });

  it("deduplicates repeated permissions", () => {
    expect(buildOrbiterNav(["players", "players"]).length).toBe(1);
  });
});

describe("liveOrbiterTournaments", () => {
  it("drops revoked, expired and permissionless assignments", () => {
    const rows = [
      tournament({ id: "ok" }),
      tournament({ id: "revoked", accessStatus: "revoked" }),
      tournament({ id: "expired", expiresAt: "2026-02-01T00:00:00Z" }),
      tournament({ id: "empty", permissions: [] }),
    ];
    expect(liveOrbiterTournaments(rows, NOW).map((t) => t.id)).toEqual(["ok"]);
  });

  it("keeps an assignment whose expiry is still in the future", () => {
    const rows = [tournament({ expiresAt: "2026-04-01T00:00:00Z" })];
    expect(liveOrbiterTournaments(rows, NOW)).toHaveLength(1);
  });
});

describe("decideOrbiterLanding", () => {
  it("reports no access when there are no live assignments", () => {
    expect(decideOrbiterLanding([], NOW)).toEqual({ kind: "no_access" });
    expect(decideOrbiterLanding([tournament({ accessStatus: "revoked" })], NOW)).toEqual({
      kind: "no_access",
    });
  });

  it("opens the single assignment at its first permitted module", () => {
    const result = decideOrbiterLanding(
      [tournament({ permissions: ["standings", "checkin"] })],
      NOW,
    );
    expect(result).toEqual({ kind: "tournament", tournamentId: "t1", slug: "check-in" });
  });

  it("shows the picker for multiple live assignments", () => {
    const result = decideOrbiterLanding([tournament({ id: "a" }), tournament({ id: "b" })], NOW);
    expect(result).toEqual({ kind: "select" });
  });
});

describe("decideOrbiterModule", () => {
  it("allows a granted module", () => {
    expect(decideOrbiterModule(tournament(), "check-in", NOW)).toEqual({
      allowed: true,
      permission: "checkin",
    });
  });

  it("denies a module the orbiter was not granted", () => {
    expect(decideOrbiterModule(tournament(), "rounds", NOW)).toEqual({
      allowed: false,
      reason: "missing_permission",
    });
  });

  it("denies an unassigned tournament", () => {
    expect(decideOrbiterModule(null, "overview", NOW)).toEqual({
      allowed: false,
      reason: "no_assignment",
    });
  });

  it("denies unknown and admin-only modules", () => {
    expect(decideOrbiterModule(tournament(), "settings", NOW)).toEqual({
      allowed: false,
      reason: "unknown_module",
    });
  });

  it("denies expired and revoked access even when the permission exists", () => {
    expect(
      decideOrbiterModule(tournament({ expiresAt: "2026-01-01T00:00:00Z" }), "overview", NOW),
    ).toEqual({ allowed: false, reason: "assignment_expired" });
    expect(decideOrbiterModule(tournament({ accessStatus: "revoked" }), "overview", NOW)).toEqual({
      allowed: false,
      reason: "assignment_revoked",
    });
  });
});

describe("findWorkspaceTournament", () => {
  it("matches by id and returns null otherwise", () => {
    const rows = [tournament({ id: "a" }), tournament({ id: "b" })];
    expect(findWorkspaceTournament(rows, "b")?.id).toBe("b");
    expect(findWorkspaceTournament(rows, "zzz")).toBeNull();
  });
});
