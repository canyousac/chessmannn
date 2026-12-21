import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAuthorizationCache } from "@/services/academy/authorization-cache";
import {
  buildAssignmentPlan,
  canConvertToOrbiter,
  decideRestore,
  findForeignTournaments,
  isManageableAsOrbiter,
  summarizeStaffRow,
  toRpcAssignments,
  validateAssignments,
  validateOrbiterInvite,
  type AssignmentDraft,
  type TournamentOption,
} from "@/services/academy/orbiter-management";
import { assertAcademyAdmin, resolveAcademyMembership } from "@/services/academy/academy.functions";
import { ServerFnError } from "@/lib/server-error";

const NOW = new Date("2026-08-12T10:00:00.000Z");
const FUTURE = "2026-08-12T17:00:00.000Z";
const PAST = "2026-08-11T17:00:00.000Z";

const ACADEMY_A = "11111111-1111-4111-8111-111111111111";
const ACADEMY_B = "22222222-2222-4222-8222-222222222222";
const TOURNAMENT_A1 = "aaaaaaa1-1111-4111-8111-111111111111";
const TOURNAMENT_A2 = "aaaaaaa2-1111-4111-8111-111111111111";
const TOURNAMENT_B1 = "bbbbbbb1-2222-4222-8222-222222222222";

const academyTournaments: TournamentOption[] = [
  { id: TOURNAMENT_A1, name: "Bangalore Open 2026", academyId: ACADEMY_A },
  { id: TOURNAMENT_A2, name: "Academy Championship 2026", academyId: ACADEMY_A },
  { id: TOURNAMENT_B1, name: "Other Academy Cup", academyId: ACADEMY_B },
];

const full: AssignmentDraft = {
  tournamentId: TOURNAMENT_A1,
  permissions: ["overview", "players", "checkin", "rounds", "standings", "playoff", "results"],
  expiresAt: FUTURE,
};

/** Minimal supabase stub: only what the academy guards actually call. */
function fakeSupabase(membershipRow: unknown) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => ({ maybeSingle: async () => ({ data: membershipRow, error: null }) }),
          }),
        }),
      }),
    }),
    rpc: vi.fn(async () => ({ data: null, error: { code: "PGRST202" } })),
  } as never;
}

const memberRow = (role: string, orgId = ACADEMY_A, status = "active") => ({
  organization_id: orgId,
  user_id: "user-1",
  role,
  status,
  created_at: NOW.toISOString(),
  organizations: { name: "Academy A" },
});

describe("staff listing", () => {
  it("1. lists academy arbiters with live access, expiry and status", () => {
    const summary = summarizeStaffRow(
      "orbiter",
      [
        { status: "active", expiresAt: FUTURE },
        { status: "revoked", expiresAt: null },
      ],
      { now: NOW },
    );
    expect(summary).toEqual({ liveTournaments: 1, nextExpiry: FUTURE, status: "active" });
  });

  it("shows academy admins as full-access staff, never as manageable arbiters", () => {
    expect(summarizeStaffRow("owner", [], { now: NOW }).status).toBe("staff");
    expect(summarizeStaffRow("admin", [], { now: NOW }).status).toBe("staff");
    expect(isManageableAsOrbiter("owner")).toBe(false);
    expect(isManageableAsOrbiter("admin")).toBe(false);
    expect(isManageableAsOrbiter("orbiter")).toBe(true);
    expect(canConvertToOrbiter("owner")).toBe(false);
    expect(canConvertToOrbiter("admin")).toBe(false);
    expect(canConvertToOrbiter(null)).toBe(true);
  });
});

describe("creating an orbiter", () => {
  it("2. accepts a valid orbiter with email, tournament, permissions and expiry", () => {
    const result = validateOrbiterInvite({ email: "Ravi@Example.com ", assignments: [full] }, NOW);
    expect(result).toEqual({ ok: true, errors: [] });
    expect(toRpcAssignments([full])[0]).toEqual({
      tournament_id: TOURNAMENT_A1,
      expires_at: FUTURE,
      permissions: full.permissions,
    });
  });

  it("rejects a bad email, no tournament, or a tournament with no permissions", () => {
    expect(validateOrbiterInvite({ email: "nope", assignments: [full] }, NOW).ok).toBe(false);
    expect(validateOrbiterInvite({ email: "a@b.co", assignments: [] }, NOW).errors).toContain(
      "Assign at least one tournament.",
    );
    expect(
      validateOrbiterInvite({ email: "a@b.co", assignments: [{ ...full, permissions: [] }] }, NOW)
        .errors,
    ).toContain("Select at least one permission for every assigned tournament.");
  });
});

describe("tournament assignment and academy isolation", () => {
  it("3. accepts tournaments belonging to the admin's academy", () => {
    expect(findForeignTournaments([full], academyTournaments, ACADEMY_A)).toEqual([]);
  });

  it("4./11. rejects a tournament belonging to another academy", () => {
    const foreign: AssignmentDraft = { ...full, tournamentId: TOURNAMENT_B1 };
    expect(findForeignTournaments([foreign], academyTournaments, ACADEMY_A)).toEqual([
      TOURNAMENT_B1,
    ]);
    // And an admin of academy B sees none of academy A's tournaments.
    expect(findForeignTournaments([full], academyTournaments, ACADEMY_B)).toEqual([TOURNAMENT_A1]);
  });

  it("5. supports different permissions per tournament for the same orbiter", () => {
    const drafts: AssignmentDraft[] = [
      full,
      { tournamentId: TOURNAMENT_A2, permissions: ["players", "results"], expiresAt: null },
    ];
    expect(validateAssignments(drafts, { now: NOW }).ok).toBe(true);
    const payload = toRpcAssignments(drafts);
    expect(payload[0]!.permissions).toHaveLength(7);
    expect(payload[1]!.permissions).toEqual(["players", "results"]);
  });

  it("6. keeps expiry per assignment and refuses past expiry", () => {
    const drafts: AssignmentDraft[] = [
      { ...full, expiresAt: FUTURE },
      { tournamentId: TOURNAMENT_A2, permissions: ["results"], expiresAt: null },
    ];
    expect(validateAssignments(drafts, { now: NOW }).ok).toBe(true);
    expect(validateAssignments([{ ...full, expiresAt: PAST }], { now: NOW }).errors).toContain(
      "Access expiry must be in the future.",
    );
  });
});

describe("status management", () => {
  it("7. revokes removed assignments instead of deleting them", () => {
    const plan = buildAssignmentPlan(
      [
        { id: "access-1", tournamentId: TOURNAMENT_A1, status: "active" },
        { id: "access-2", tournamentId: TOURNAMENT_A2, status: "active" },
      ],
      [full],
    );
    expect(plan.revokeIds).toEqual(["access-2"]);
    expect(plan.upserts).toEqual([full]);
  });

  it("8. restores a revoked assignment but demands a new expiry when it already expired", () => {
    expect(decideRestore({ status: "revoked", expiresAt: null }, null, NOW)).toEqual({
      allowed: true,
      requiresNewExpiry: false,
    });
    const expired = decideRestore({ status: "revoked", expiresAt: PAST }, null, NOW);
    expect(expired.allowed).toBe(false);
    expect(expired.requiresNewExpiry).toBe(true);
    expect(decideRestore({ status: "revoked", expiresAt: PAST }, FUTURE, NOW).allowed).toBe(true);
    expect(decideRestore({ status: "revoked", expiresAt: PAST }, PAST, NOW).allowed).toBe(false);
  });
});

describe("server-side authorization guards", () => {
  // Each case is a different caller wearing the same test user id; the
  // short-lived membership cache must never bleed one role into the next.
  beforeEach(() => clearAuthorizationCache());

  it("admin/owner passes the academy admin guard", async () => {
    await expect(
      assertAcademyAdmin({ supabase: fakeSupabase(memberRow("owner")), userId: "user-1" }),
    ).resolves.toMatchObject({ academyId: ACADEMY_A, role: "owner" });
  });

  it("9. an orbiter is refused Staff & Arbiters management with 403", async () => {
    const promise = assertAcademyAdmin({
      supabase: fakeSupabase(memberRow("orbiter")),
      userId: "user-1",
    });
    await expect(promise).rejects.toBeInstanceOf(ServerFnError);
    await promise.catch((error: Response) => expect(error.status).toBe(403));
  });

  it("10. a plain member (non-admin) cannot modify orbiter assignments", async () => {
    await expect(
      assertAcademyAdmin({ supabase: fakeSupabase(memberRow("member")), userId: "user-1" }),
    ).rejects.toBeInstanceOf(ServerFnError);
  });

  it("a suspended admin is refused", async () => {
    await expect(
      assertAcademyAdmin({
        supabase: fakeSupabase(memberRow("admin", ACADEMY_A, "suspended")),
        userId: "user-1",
      }),
    ).rejects.toBeInstanceOf(ServerFnError);
  });

  it("11. membership resolves only within the caller's own academy", async () => {
    const membership = await resolveAcademyMembership({
      supabase: fakeSupabase(memberRow("admin", ACADEMY_B)),
      userId: "user-1",
    });
    expect(membership?.academyId).toBe(ACADEMY_B);
    // Cross-academy write attempts are rejected before touching the database.
    expect(findForeignTournaments([full], academyTournaments, membership!.academyId)).toEqual([
      TOURNAMENT_A1,
    ]);
  });
});
