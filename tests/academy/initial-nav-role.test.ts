import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  homeAcademyRoleFromMemberships,
  initialNavRole,
  isAcademyAdmin,
  minimalWorkspaceNav,
  type AcademyRole,
  type HomeAcademyRole,
} from "@/services/academy/academy-authorization";

type Rows = { role: string }[];
const state: { rows: Rows | null; error: boolean; calls: number } = {
  rows: [],
  error: false,
  calls: 0,
};

vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: async () => {
      state.calls += 1;
      return state.error
        ? { data: null, error: { message: "boom" } }
        : { data: state.rows, error: null };
    },
  };
  return {
    supabase: {
      from: () => chain,
      rpc: async () => ({ data: [], error: null }),
    },
  };
});

const menu = (org: { role: AcademyRole } | null, early: HomeAcademyRole | null) => {
  const role = initialNavRole(org, early);
  return { minimal: minimalWorkspaceNav(role ? { role } : org), admin: isAcademyAdmin(role) };
};

/** Every visible state from the first render to the bootstrap finishing. */
const timeline = (early: HomeAcademyRole | null, finalRole: AcademyRole) => [
  menu(null, early),
  menu({ role: finalRole }, early),
];

let seq = 0;
const freshUser = () => `user-${++seq}`;

beforeEach(() => {
  state.rows = [];
  state.error = false;
  state.calls = 0;
});

describe("home academy role before first render", () => {
  it.each([
    ["owner", true],
    ["admin", true],
    ["member", false],
  ] as const)("%s: full menu on first render and never regresses", async (role, admin) => {
    const { loadHomeAcademyRole } = await import("@/services/academy/home-academy-role");
    state.rows = [{ role }];
    const early = await loadHomeAcademyRole(freshUser());
    expect(early).toBe(role);
    for (const step of timeline(early, role)) expect(step).toEqual({ minimal: false, admin });
  });

  it("orbiter-only seat stays minimal on every step", async () => {
    const { loadHomeAcademyRole } = await import("@/services/academy/home-academy-role");
    state.rows = [{ role: "orbiter" }];
    const early = await loadHomeAcademyRole(freshUser());
    expect(early).toBeNull();
    for (const step of timeline(early, "orbiter")) expect(step.minimal).toBe(true);
  });

  it("a failed lookup fails safe to the minimal menu", async () => {
    const { loadHomeAcademyRole } = await import("@/services/academy/home-academy-role");
    state.error = true;
    expect(await loadHomeAcademyRole(freshUser())).toBeNull();
    expect(menu(null, null).minimal).toBe(true);
  });

  it("reuses one lookup per user across navigations", async () => {
    const { loadHomeAcademyRole } = await import("@/services/academy/home-academy-role");
    state.rows = [{ role: "owner" }];
    const id = freshUser();
    await loadHomeAcademyRole(id);
    await loadHomeAcademyRole(id);
    expect(state.calls).toBe(1);
  });

  it("an orbiter seat in another academy is not home membership", () => {
    expect(homeAcademyRoleFromMemberships([{ role: "orbiter" }])).toBeNull();
    expect(homeAcademyRoleFromMemberships(null)).toBeNull();
  });

  it("resolved organization keeps existing staff navigation", () => {
    expect(menu({ role: "admin" }, null)).toEqual({ minimal: false, admin: true });
    expect(menu({ role: "member" }, "member")).toEqual({ minimal: false, admin: false });
  });
});
