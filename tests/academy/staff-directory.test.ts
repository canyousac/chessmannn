import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAcademyStaffDirectory } from "@/services/academy/staff-directory";

const ACADEMY_A = "11111111-1111-4111-8111-111111111111";
const ACADEMY_B = "22222222-2222-4222-8222-222222222222";

interface Row {
  [key: string]: unknown;
}

interface World {
  members: Record<string, Row[]>;
  profiles: Row[];
  access: Record<string, Row[]>;
  /** Simulates PostgREST rejecting an embed / a failing table read. */
  failOn?: string;
}

/**
 * Minimal PostgREST-shaped stub. It records the requested tables and the
 * `select` strings so tests can assert that the staff query never tries to
 * embed profiles (no FK exists between organization_members and profiles).
 */
function makeSupabase(world: World) {
  const calls: { table: string; select: string; org?: string; ids?: string[] }[] = [];
  const supabase = {
    from(table: string) {
      const call: { table: string; select: string; org?: string; ids?: string[] } = {
        table,
        select: "",
      };
      calls.push(call);
      const builder = {
        select(select: string) {
          call.select = select;
          return builder;
        },
        eq(_column: string, value: string) {
          call.org = value;
          return builder;
        },
        in(_column: string, values: string[]) {
          call.ids = values;
          return builder;
        },
        is() {
          return builder;
        },
        order() {
          return builder;
        },
        then(resolve: (value: { data: Row[] | null; error: { message: string } | null }) => void) {
          if (table === "academy_arbiter_records") {
            resolve({ data: null, error: { message: "missing", code: "PGRST205" } } as never);
            return;
          }
          if (world.failOn === table) {
            resolve({ data: null, error: { message: `relation ${table} failed` } });
            return;
          }
          if (table === "organization_members") {
            resolve({ data: world.members[call.org ?? ""] ?? [], error: null });
            return;
          }
          if (table === "profiles") {
            const ids = call.ids ?? [];
            resolve({
              data: world.profiles.filter((p) => ids.includes(p["id"] as string)),
              error: null,
            });
            return;
          }
          resolve({ data: world.access[call.org ?? ""] ?? [], error: null });
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;
  return { supabase, calls };
}

function world(overrides: Partial<World> = {}): World {
  return {
    members: {
      [ACADEMY_A]: [
        {
          organization_id: ACADEMY_A,
          user_id: "user-admin",
          role: "admin",
          status: "active",
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-01-02T00:00:00.000Z",
        },
        {
          organization_id: ACADEMY_A,
          user_id: "user-orbiter",
          role: "orbiter",
          status: "active",
          created_at: "2026-01-03T00:00:00.000Z",
          updated_at: null,
        },
        {
          organization_id: ACADEMY_A,
          user_id: "user-no-profile",
          role: "orbiter",
          status: "active",
          created_at: "2026-01-04T00:00:00.000Z",
          updated_at: null,
        },
      ],
      [ACADEMY_B]: [
        {
          organization_id: ACADEMY_B,
          user_id: "user-b",
          role: "admin",
          status: "active",
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: null,
        },
      ],
    },
    profiles: [
      { id: "user-admin", display_name: "Ada Admin", email: "ada@example.com" },
      { id: "user-orbiter", display_name: null, email: "orb@example.com" },
      { id: "user-b", display_name: "Bob B", email: "bob@example.com" },
    ],
    access: {
      [ACADEMY_A]: [
        { user_id: "user-orbiter", status: "active", expires_at: null },
        { user_id: "user-orbiter", status: "active", expires_at: "2020-01-01T00:00:00.000Z" },
        { user_id: "user-orbiter", status: "revoked", expires_at: null },
      ],
    },
    ...overrides,
  };
}

describe("academy staff directory", () => {
  it("loads staff with name, email, role and status", async () => {
    const { supabase } = makeSupabase(world());
    const rows = await loadAcademyStaffDirectory({ supabase }, ACADEMY_A);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      userId: "user-admin",
      role: "admin",
      status: "active",
      displayName: "Ada Admin",
      email: "ada@example.com",
      updatedAt: "2026-01-02T00:00:00.000Z",
    });
  });

  it("never embeds profiles through organization_members (no FK exists)", async () => {
    const { supabase, calls } = makeSupabase(world());
    await loadAcademyStaffDirectory({ supabase }, ACADEMY_A);
    const memberCall = calls.find((c) => c.table === "organization_members");
    expect(memberCall?.select).not.toContain("profiles");
    expect(calls.map((c) => c.table)).toContain("profiles");
  });

  it("scopes both reads to the caller's academy only", async () => {
    const { supabase, calls } = makeSupabase(world());
    const rows = await loadAcademyStaffDirectory({ supabase }, ACADEMY_A);
    expect(rows.map((r) => r.userId)).not.toContain("user-b");
    expect(calls.find((c) => c.table === "organization_members")?.org).toBe(ACADEMY_A);
    expect(calls.find((c) => c.table === "orbiter_tournament_access")?.org).toBe(ACADEMY_A);
    expect(calls.find((c) => c.table === "profiles")?.ids).not.toContain("user-b");
  });

  it("returns other academies' staff only for that academy", async () => {
    const { supabase } = makeSupabase(world());
    const rows = await loadAcademyStaffDirectory({ supabase }, ACADEMY_B);
    expect(rows.map((r) => r.email)).toEqual(["bob@example.com"]);
  });

  it("tolerates a missing profile row without failing the list", async () => {
    const { supabase } = makeSupabase(world());
    const rows = await loadAcademyStaffDirectory({ supabase }, ACADEMY_A);
    const orphan = rows.find((r) => r.userId === "user-no-profile");
    expect(orphan).toMatchObject({ displayName: null, email: null });
  });

  it("counts only live orbiter assignments", async () => {
    const { supabase } = makeSupabase(world());
    const rows = await loadAcademyStaffDirectory({ supabase }, ACADEMY_A);
    expect(rows.find((r) => r.userId === "user-orbiter")?.activeAssignments).toBe(1);
    expect(rows.find((r) => r.userId === "user-admin")?.activeAssignments).toBe(0);
  });

  it("surfaces a genuine database error instead of an empty list", async () => {
    const { supabase } = makeSupabase(world({ failOn: "profiles" }));
    await expect(loadAcademyStaffDirectory({ supabase }, ACADEMY_A)).rejects.toThrow(
      /relation profiles failed/,
    );
    const members = makeSupabase(world({ failOn: "organization_members" }));
    await expect(
      loadAcademyStaffDirectory({ supabase: members.supabase }, ACADEMY_A),
    ).rejects.toThrow(/relation organization_members failed/);
  });

  it("skips the profile query entirely when the academy has no members", async () => {
    const { supabase, calls } = makeSupabase(world({ members: {} }));
    await expect(loadAcademyStaffDirectory({ supabase }, ACADEMY_A)).resolves.toEqual([]);
    expect(calls.map((c) => c.table)).not.toContain("profiles");
  });
});
