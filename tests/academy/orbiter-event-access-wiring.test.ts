/**
 * Event-aware Arbiter access — server wiring + selector UI.
 *
 * Exercises the real `authorizeTournamentAccess` code path against a fake
 * Supabase client that answers exactly the queries the guard makes:
 *   organization_members -> tournaments -> orbiter_tournament_access
 * so inherited (event) access, direct access, academy isolation and
 * expiry/revocation are asserted on the shipped decision logic.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { authorizeTournamentAccess } from "@/services/academy/academy.functions";
import { clearAuthorizationCache } from "@/services/academy/authorization-cache";

const ACADEMY_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const ACADEMY_B = "bbbbbbbb-0000-4000-8000-00000000000b";
const EVENT = "eeeeeeee-0000-4000-8000-00000000000e";
const T_IN_EVENT = "11111111-0000-4000-8000-000000000001";
const T_STANDALONE = "22222222-0000-4000-8000-000000000002";
const USER = "cccccccc-0000-4000-8000-000000000003";

type AccessRow = {
  tournament_id?: string | null;
  event_id?: string | null;
  status: string;
  expires_at: string | null;
  orbiter_permissions: { permission: string }[];
};

interface World {
  role: string;
  memberOrg: string;
  memberStatus?: string;
  tournaments: Record<string, { id: string; organization_id: string; event_id: string | null }>;
  access: AccessRow[];
}

/** Fake client: supports `.eq().maybeSingle()` and `.eq().or()` list reads. */
function makeContext(world: World) {
  const client = {
    rpc: async () => ({ data: null, error: { code: "PGRST202" } }),
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const builder: Record<string, unknown> = {
        select: () => builder,
        order: () => builder,
        limit: () => builder,
        in: (column: string, values: unknown[]) => {
          filters[column] = values[0];
          return builder;
        },
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return builder;
        },
        maybeSingle: async () => {
          if (table === "organization_members") {
            return {
              data: {
                organization_id: world.memberOrg,
                user_id: USER,
                role: world.role,
                status: world.memberStatus ?? "active",
                organizations: { id: world.memberOrg, name: "Test Academy" },
              },
              error: null,
            };
          }
          if (table === "tournaments") {
            return { data: world.tournaments[filters["id"] as string] ?? null, error: null };
          }
          // direct-only access read (tournament with no event)
          const row = world.access.find((a) => a.tournament_id === filters["tournament_id"]);
          return { data: row ?? null, error: null };
        },
        // event-aware access read: tournament_id.eq.X,event_id.eq.Y
        or: async (expression: string) => {
          const ids = expression.split(",").map((part) => part.split(".eq.")[1]);
          const rows = world.access.filter(
            (a) =>
              (a.tournament_id && ids.includes(a.tournament_id)) ||
              (a.event_id && ids.includes(a.event_id)),
          );
          return { data: rows, error: null };
        },
      };
      return builder;
    },
  };
  return { supabase: client as never, userId: USER };
}

const live = (
  permissions: string[],
): Pick<AccessRow, "status" | "expires_at" | "orbiter_permissions"> => ({
  status: "active",
  expires_at: null,
  orbiter_permissions: permissions.map((permission) => ({ permission })),
});

const baseTournaments = {
  [T_IN_EVENT]: { id: T_IN_EVENT, organization_id: ACADEMY_A, event_id: EVENT },
  [T_STANDALONE]: { id: T_STANDALONE, organization_id: ACADEMY_A, event_id: null },
};

describe("event-aware orbiter authorization", () => {
  beforeEach(() => clearAuthorizationCache());

  it("an event assignment authorizes a tournament that belongs to the event", async () => {
    const context = makeContext({
      role: "orbiter",
      memberOrg: ACADEMY_A,
      tournaments: baseTournaments,
      access: [{ event_id: EVENT, ...live(["players"]) }],
    });
    await expect(authorizeTournamentAccess(context, T_IN_EVENT, "players")).resolves.toMatchObject({
      via: "orbiter_permission",
    });
  });

  it("an event assignment does not grant permissions it never included", async () => {
    const context = makeContext({
      role: "orbiter",
      memberOrg: ACADEMY_A,
      tournaments: baseTournaments,
      access: [{ event_id: EVENT, ...live(["players"]) }],
    });
    await expect(authorizeTournamentAccess(context, T_IN_EVENT, "rounds")).rejects.toBeTruthy();
  });

  it("a direct assignment to a standalone tournament still works", async () => {
    const context = makeContext({
      role: "orbiter",
      memberOrg: ACADEMY_A,
      tournaments: baseTournaments,
      access: [{ tournament_id: T_STANDALONE, ...live(["players"]) }],
    });
    await expect(authorizeTournamentAccess(context, T_STANDALONE, "players")).resolves.toBeTruthy();
  });

  it("a direct assignment survives alongside its event's assignment", async () => {
    const context = makeContext({
      role: "orbiter",
      memberOrg: ACADEMY_A,
      tournaments: baseTournaments,
      access: [
        { event_id: EVENT, ...live(["players"]) },
        { tournament_id: T_IN_EVENT, ...live(["rounds"]) },
      ],
    });
    // Union of both contributors, neither one replacing the other.
    await expect(authorizeTournamentAccess(context, T_IN_EVENT, "players")).resolves.toBeTruthy();
    await expect(authorizeTournamentAccess(context, T_IN_EVENT, "rounds")).resolves.toBeTruthy();
  });

  it("a revoked event assignment grants nothing", async () => {
    const context = makeContext({
      role: "orbiter",
      memberOrg: ACADEMY_A,
      tournaments: baseTournaments,
      access: [{ event_id: EVENT, ...live(["players"]), status: "revoked" }],
    });
    await expect(authorizeTournamentAccess(context, T_IN_EVENT, "players")).rejects.toBeTruthy();
  });

  it("an expired event assignment grants nothing", async () => {
    const context = makeContext({
      role: "orbiter",
      memberOrg: ACADEMY_A,
      tournaments: baseTournaments,
      access: [{ event_id: EVENT, ...live(["players"]), expires_at: "2020-01-01T00:00:00.000Z" }],
    });
    await expect(authorizeTournamentAccess(context, T_IN_EVENT, "players")).rejects.toBeTruthy();
  });

  it("academy isolation still wins over an event assignment", async () => {
    const context = makeContext({
      role: "orbiter",
      memberOrg: ACADEMY_B,
      tournaments: baseTournaments,
      access: [{ event_id: EVENT, ...live(["players"]) }],
    });
    await expect(authorizeTournamentAccess(context, T_IN_EVENT, "players")).rejects.toBeTruthy();
  });

  it("owners and admins keep full access without any assignment", async () => {
    for (const role of ["owner", "admin"]) {
      clearAuthorizationCache();
      const context = makeContext({
        role,
        memberOrg: ACADEMY_A,
        tournaments: baseTournaments,
        access: [],
      });
      await expect(
        authorizeTournamentAccess(context, T_IN_EVENT, "players"),
      ).resolves.toMatchObject({ via: "academy_staff" });
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Selector UI                                                                */
/* -------------------------------------------------------------------------- */

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("access selector UI", () => {
  const dialog = read("src/components/academy/OrbiterAccessDialog.tsx");
  const staff = read("src/routes/_authenticated/admin.staff.tsx");

  it("groups the selector into events and standalone tournaments", () => {
    expect(dialog).toContain("Events");
    expect(dialog).toContain("Standalone tournaments");
    expect(dialog).toContain("groupAccessOptions");
    expect(dialog).toContain("tournamentCountLabel");
  });

  it('calls the section "Access" when creating and keeps the edit wording', () => {
    expect(dialog).toContain('"Access"');
    expect(dialog).toContain("Event & tournament access");
  });

  it("keys drafts by target so a direct assignment is never folded into an event", () => {
    expect(dialog).toContain("targetKey");
    expect(dialog).not.toContain(
      "Tournament access, permissions and expiry are set per tournament.\n      Unchecking",
    );
  });

  it('labels the staff table column "Access" and feeds it academy events', () => {
    expect(staff).toContain(">Access<");
    expect(staff).toContain("listAssignableEvents");
    expect(staff).toContain("events={events.data ?? []}");
  });
});
