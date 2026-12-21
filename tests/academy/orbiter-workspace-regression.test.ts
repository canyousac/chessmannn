/**
 * Arbiter workspace regression suite.
 *
 * Root cause covered here: `organizations` has a staff-only SELECT policy
 * (`is_org_member(id, 'member')`, which excludes arbiters by design). Both
 * `resolveAcademyMembership()` and `getCurrentOrganization()` used
 * `organizations!inner(...)`, so for an orbiter the join dropped the row:
 *   - membership resolved to null  -> /orbiter bounced back to the Admin shell
 *   - organization resolved to none -> "No organization for current user"
 *
 * These tests pin the fixed behaviour without weakening the security model.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { clearAuthorizationCache } from "@/services/academy/authorization-cache";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { resolveAcademyMembership } from "@/services/academy/academy.functions";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import {
  buildOrbiterNav,
  decideOrbiterLanding,
  decideOrbiterModule,
  findWorkspaceTournament,
  liveOrbiterTournaments,
  type OrbiterWorkspaceTournament,
} from "@/services/academy/orbiter-workspace";

const NOW = new Date("2026-03-01T12:00:00Z");
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

/** Supabase stub where `organizations` is unreadable (orbiter RLS reality). */
function fakeSupabase(opts: {
  member: Record<string, unknown> | null;
  org: Record<string, unknown> | null;
}) {
  const builder = () => {
    const result = opts.member ? { ...opts.member, organizations: opts.org } : null;
    const chain: Record<string, unknown> = {};
    for (const key of ["select", "eq", "order", "limit"]) {
      chain[key] = () => chain;
    }
    chain.maybeSingle = async () => ({ data: result, error: null });
    return chain;
  };
  return { from: builder, rpc: async () => ({ data: null, error: { code: "PGRST202" } }) } as never;
}

const ORBITER_MEMBER = {
  organization_id: "aca-1",
  user_id: "u-1",
  role: "orbiter",
  status: "active",
  must_change_password: false,
  created_at: "2026-01-01T00:00:00Z",
};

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

// Same test user id across cases: drop the short-lived membership cache.
beforeEach(() => clearAuthorizationCache());

describe("membership resolution for a direct-created orbiter", () => {
  it("resolves membership even when the academy row is not readable", async () => {
    const membership = await resolveAcademyMembership({
      supabase: fakeSupabase({ member: ORBITER_MEMBER, org: null }),
      userId: "u-1",
    });
    expect(membership?.role).toBe("orbiter");
    expect(membership?.status).toBe("active");
    expect(membership?.academyId).toBe("aca-1");
  });

  it("uses the academy name when the row IS readable (post-migration)", async () => {
    const membership = await resolveAcademyMembership({
      supabase: fakeSupabase({ member: ORBITER_MEMBER, org: { name: "Blitz Academy" } }),
      userId: "u-1",
    });
    expect(membership?.academyName).toBe("Blitz Academy");
  });

  it("still returns null when the caller has no membership at all", async () => {
    const membership = await resolveAcademyMembership({
      supabase: fakeSupabase({ member: null, org: null }),
      userId: "u-x",
    });
    expect(membership).toBeNull();
  });
});

describe("organization resolution no longer requires staff visibility", () => {
  it("does not throw the ensureOrganization error for an orbiter", async () => {
    const org = await getCurrentOrganization({
      supabase: fakeSupabase({ member: { organization_id: "aca-1", role: "orbiter" }, org: null }),
      userId: "u-1",
    });
    expect(org.id).toBe("aca-1");
    expect(org.role).toBe("orbiter");
    expect(org.needsOnboarding).toBe(false);
  });

  it("still fails loudly when the user truly has no membership", async () => {
    await expect(
      getCurrentOrganization({
        supabase: fakeSupabase({ member: null, org: null }),
        userId: "u-1",
      }),
    ).rejects.toThrow(/No organization for current user/);
  });

  it("keeps admin behaviour intact when the org row is readable", async () => {
    const org = await getCurrentOrganization({
      supabase: fakeSupabase({
        member: { organization_id: "aca-1", role: "admin" },
        org: { name: "Blitz Academy", kind: "academy", logo_url: null },
      }),
      userId: "u-2",
    });
    expect(org).toMatchObject({ id: "aca-1", name: "Blitz Academy", role: "admin" });
  });
});

describe("one canonical workspace shell", () => {
  const authRoute =
    read("src/routes/_authenticated/route.tsx") +
    read("src/components/workspace/WorkspaceShell.tsx");
  const orbiterRoute = read("src/routes/orbiter/route.tsx");

  it("keeps arbiters inside the canonical workspace instead of a second shell", () => {
    // The old behaviour bounced arbiters to /orbiter. There is one workspace now.
    expect(authRoute).not.toMatch(/redirect\(\{ to: "\/orbiter"/);
    expect(authRoute).toContain("SidebarContents");
  });

  it("does not depend on the legacy invite claim for the auth gate", () => {
    const beforeLoad = authRoute.slice(
      authRoute.indexOf("beforeLoad:"),
      authRoute.indexOf("component: AuthLayout"),
    );
    expect(beforeLoad).not.toContain("claimAcademyInvites");
  });

  it("keeps the forced password-change gate on the canonical layout", () => {
    expect(authRoute).toContain("ForcePasswordChange");
  });

  it("leaves no Arbiter-specific shell behind", () => {
    expect(existsSync(resolve(process.cwd(), "src/components/academy/OrbiterShell.tsx"))).toBe(
      false,
    );
    expect(orbiterRoute).not.toContain("SidebarContents");
    expect(orbiterRoute).not.toContain("OrbiterShell");
  });
});

describe("assigned tournaments and modules", () => {
  it("returns only live assignments", () => {
    const rows = [
      tournament({ id: "assigned" }),
      tournament({ id: "revoked", accessStatus: "revoked" }),
      tournament({ id: "expired", expiresAt: "2026-02-01T00:00:00Z" }),
    ];
    expect(liveOrbiterTournaments(rows, NOW).map((t) => t.id)).toEqual(["assigned"]);
  });

  it("never resolves an unassigned tournament id", () => {
    expect(findWorkspaceTournament([tournament({ id: "a" })], "b")).toBeNull();
    expect(decideOrbiterModule(null, "overview", NOW)).toEqual({
      allowed: false,
      reason: "no_assignment",
    });
  });

  it("shows and allows only granted modules", () => {
    const assignment = tournament({ permissions: ["checkin", "results"] });
    expect(buildOrbiterNav(assignment.permissions).map((n) => n.slug)).toEqual([
      "check-in",
      "results",
    ]);
    expect(decideOrbiterModule(assignment, "check-in", NOW).allowed).toBe(true);
    expect(decideOrbiterModule(assignment, "rounds", NOW)).toEqual({
      allowed: false,
      reason: "missing_permission",
    });
  });

  it("auto-opens a single assignment at its first granted module", () => {
    expect(decideOrbiterLanding([tournament({ permissions: ["results"] })], NOW)).toEqual({
      kind: "tournament",
      tournamentId: "t1",
      slug: "results",
    });
  });
});

describe("database layer", () => {
  const migration = read("db/migrations/20260846000000_orbiter_own_academy_visibility.sql");
  const foundation = read("db/migrations/20260838000000_academy_orbiter_foundation.sql");

  it("grants an orbiter read access to their own academy row only", () => {
    expect(migration).toContain("organizations_select_orbiter");
    expect(migration).toContain("public.is_org_member(id, 'orbiter')");
  });

  it("does not add orbiter to the staff member ladder", () => {
    expect(migration).not.toMatch(/when 'member' then/);
    expect(foundation).toContain("when 'member' then m.role in ('member','admin','owner')");
    expect(foundation).toContain("when 'orbiter' then m.role = 'orbiter'");
  });
});
