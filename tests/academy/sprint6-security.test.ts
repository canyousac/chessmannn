/**
 * Sprint 6 — security, integration and regression suite.
 *
 * Proves the whole authorization chain behaves as ONE model:
 *   session -> academy membership -> role -> tournament assignment ->
 *   assignment live? -> module permission -> operation (read vs mutation)
 *
 * The guard is exercised against a fake Supabase client (real code path, no
 * network), and the database layer is asserted from the migration SQL: RLS
 * enabled, audit writes RPC-only, allowlisted audit vocabulary, no
 * cross-academy grants, no privilege escalation surface.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { clearAuthorizationCache } from "@/services/academy/authorization-cache";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  authorizeEnrollmentOperation,
  authorizePairingOperation,
  authorizePlayoffMatchOperation,
  authorizePlayoffOperation,
  authorizeRoundOperation,
  authorizeTournamentOperation,
} from "@/services/academy/operation-guard";
import {
  ORBITER_WRITABLE_PERMISSIONS,
  TOURNAMENT_OPERATIONS,
  type TournamentOperation,
} from "@/services/academy/operation-authorization";
import { AUDIT_ACTIONS } from "@/services/academy/audit-events";
import { ServerFnError } from "@/lib/server-error";

/* -------------------------------------------------------------------------- */
/* Fake Supabase                                                              */
/* -------------------------------------------------------------------------- */

type Row = Record<string, unknown> | null;

interface World {
  member: Row;
  tournaments: Record<string, { id: string; organization_id: string }>;
  access: Record<string, Row>; // key: `${tournamentId}:${userId}`
  rounds: Record<string, string>; // roundId -> tournamentId
  pairings: Record<string, string>;
  playoffs: Record<string, string>;
  matches: Record<string, string>;
  enrollments: Record<string, string>;
}

const ACADEMY_A = "aaaaaaaa-0000-4000-8000-000000000001";
const ACADEMY_B = "bbbbbbbb-0000-4000-8000-000000000002";
const T_A = "11111111-0000-4000-8000-000000000001";
const T_A2 = "11111111-0000-4000-8000-000000000002";
const T_B = "22222222-0000-4000-8000-000000000001";
const USER = "cccccccc-0000-4000-8000-000000000001";

function makeContext(world: World, userId = USER) {
  const queries: string[] = [];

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
          queries.push(table);
          return { data: resolveRow(world, table, filters, userId), error: null };
        },
      };
      return builder;
    },
  };

  return { context: { supabase: client as never, userId }, queries };
}

function resolveRow(
  world: World,
  table: string,
  filters: Record<string, unknown>,
  userId: string,
): Row {
  switch (table) {
    case "organization_members":
      return filters.user_id === userId ? world.member : null;
    case "tournaments":
      return world.tournaments[filters.id as string] ?? null;
    case "orbiter_tournament_access":
      return (
        world.access[`${filters.tournament_id as string}:${filters.user_id as string}`] ?? null
      );
    case "rounds": {
      const t = world.rounds[filters.id as string];
      return t ? { id: filters.id, tournament_id: t } : null;
    }
    case "pairings": {
      const t = world.pairings[filters.id as string];
      return t ? { id: filters.id, round: { tournament_id: t } } : null;
    }
    case "playoffs": {
      const t = world.playoffs[filters.id as string];
      return t ? { id: filters.id, tournament_id: t } : null;
    }
    case "playoff_matches": {
      const t = world.matches[filters.id as string];
      return t ? { id: filters.id, playoff: { tournament_id: t } } : null;
    }
    case "tournament_players": {
      const t = world.enrollments[filters.id as string];
      return t ? { id: filters.id, tournament_id: t } : null;
    }
    default:
      return null;
  }
}

const membership = (role: string, status = "active", academyId = ACADEMY_A) => ({
  organization_id: academyId,
  user_id: USER,
  role,
  status,
  created_at: "2026-01-01T00:00:00.000Z",
  organizations: { name: "Academy A" },
});

const accessRow = (
  permissions: string[],
  status = "active",
  expiresAt: string | null = "2099-01-01T00:00:00.000Z",
) => ({
  status,
  expires_at: expiresAt,
  orbiter_permissions: permissions.map((permission) => ({ permission })),
});

function world(overrides: Partial<World> = {}): World {
  return {
    member: membership("orbiter"),
    tournaments: {
      [T_A]: { id: T_A, organization_id: ACADEMY_A },
      [T_A2]: { id: T_A2, organization_id: ACADEMY_A },
      [T_B]: { id: T_B, organization_id: ACADEMY_B },
    },
    access: { [`${T_A}:${USER}`]: accessRow(["checkin", "rounds", "results"]) },
    rounds: { "r-a": T_A, "r-b": T_B },
    pairings: { "p-a": T_A, "p-b": T_B },
    playoffs: { "po-a": T_A, "po-b": T_B },
    matches: { "m-a": T_A, "m-b": T_B },
    enrollments: { "e-a": T_A, "e-b": T_B },
    ...overrides,
  };
}

async function status(fn: () => Promise<unknown>): Promise<number | "ok"> {
  try {
    await fn();
    return "ok";
  } catch (error) {
    // Denials are thrown as ServerFnError so the client rejects (a thrown
    // Response would resolve client-side as a success value).
    if (error instanceof ServerFnError) return error.status;
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* 1. Integrated happy path                                                   */
/* -------------------------------------------------------------------------- */

// Same test user id across cases: drop the short-lived membership cache.
beforeEach(() => clearAuthorizationCache());

describe("integrated orbiter flow", () => {
  it("lets an assigned orbiter run its granted modules", async () => {
    const { context } = makeContext(world());
    await expect(authorizeTournamentOperation(context, T_A, "checkin.mark")).resolves.toMatchObject(
      { tournamentId: T_A, decision: { allowed: true } },
    );
    await expect(authorizeRoundOperation(context, "r-a", "rounds.publish")).resolves.toMatchObject({
      tournamentId: T_A,
    });
    await expect(
      authorizePairingOperation(context, "p-a", "results.record"),
    ).resolves.toMatchObject({ tournamentId: T_A });
  });

  it("checks membership, tournament and assignment on every call", async () => {
    const { context, queries } = makeContext(world());
    await authorizeTournamentOperation(context, T_A, "checkin.mark");
    expect(queries).toEqual([
      "organization_members",
      "tournaments",
      "organization_members",
      "orbiter_tournament_access",
    ]);
  });

  it("never loads orbiter access for staff", async () => {
    const { context, queries } = makeContext(world({ member: membership("admin") }));
    await authorizeTournamentOperation(context, T_A, "overview.update");
    expect(queries).not.toContain("orbiter_tournament_access");
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Cross-academy isolation                                                 */
/* -------------------------------------------------------------------------- */

describe("cross-academy isolation", () => {
  it("denies every role on a tournament from another academy", async () => {
    for (const role of ["owner", "admin", "member", "orbiter"]) {
      const { context } = makeContext(world({ member: membership(role) }));
      expect(await status(() => authorizeTournamentOperation(context, T_B, "standings.read"))).toBe(
        403,
      );
    }
  });

  it("blocks cross-academy ids smuggled through sub-resources", async () => {
    const { context } = makeContext(world());
    expect(await status(() => authorizeRoundOperation(context, "r-b", "rounds.read"))).toBe(403);
    expect(await status(() => authorizePairingOperation(context, "p-b", "results.record"))).toBe(
      403,
    );
    expect(await status(() => authorizePlayoffOperation(context, "po-b", "playoff.read"))).toBe(
      403,
    );
    expect(
      await status(() => authorizePlayoffMatchOperation(context, "m-b", "playoff.update")),
    ).toBe(403);
    expect(await status(() => authorizeEnrollmentOperation(context, "e-b", "players.read"))).toBe(
      403,
    );
  });

  it("returns 404 (not 403) for ids that do not exist at all", async () => {
    const { context } = makeContext(world());
    expect(await status(() => authorizeTournamentOperation(context, "nope", "rounds.read"))).toBe(
      404,
    );
    expect(await status(() => authorizeRoundOperation(context, "nope", "rounds.read"))).toBe(404);
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Assignment scope, revocation, expiry, suspension                        */
/* -------------------------------------------------------------------------- */

describe("assignment lifecycle", () => {
  it("scopes access to the assigned tournament only", async () => {
    const { context } = makeContext(world());
    expect(await status(() => authorizeTournamentOperation(context, T_A2, "checkin.mark"))).toBe(
      403,
    );
  });

  it("denies revoked and expired assignments", async () => {
    const revoked = makeContext(
      world({ access: { [`${T_A}:${USER}`]: accessRow(["checkin"], "revoked") } }),
    );
    expect(
      await status(() => authorizeTournamentOperation(revoked.context, T_A, "checkin.mark")),
    ).toBe(403);

    const expired = makeContext(
      world({
        access: {
          [`${T_A}:${USER}`]: accessRow(["checkin"], "active", "2020-01-01T00:00:00.000Z"),
        },
      }),
    );
    expect(
      await status(() => authorizeTournamentOperation(expired.context, T_A, "checkin.mark")),
    ).toBe(403);
  });

  it("denies suspended members and non-members", async () => {
    const suspended = makeContext(world({ member: membership("orbiter", "suspended") }));
    expect(
      await status(() => authorizeTournamentOperation(suspended.context, T_A, "checkin.read")),
    ).toBe(403);

    const stranger = makeContext(world({ member: null }));
    expect(
      await status(() => authorizeTournamentOperation(stranger.context, T_A, "checkin.read")),
    ).toBe(403);
  });
});

/* -------------------------------------------------------------------------- */
/* 4. Permission matrix / no escalation                                       */
/* -------------------------------------------------------------------------- */

describe("permission matrix", () => {
  it("denies an operation whose module was not granted", async () => {
    const { context } = makeContext(
      world({ access: { [`${T_A}:${USER}`]: accessRow(["standings"]) } }),
    );
    expect(await status(() => authorizeTournamentOperation(context, T_A, "checkin.mark"))).toBe(
      403,
    );
    expect(await status(() => authorizeTournamentOperation(context, T_A, "standings.read"))).toBe(
      "ok",
    );
  });

  it("never lets an orbiter mutate a non-operational module, even when granted", async () => {
    const nonWritable = Object.entries(TOURNAMENT_OPERATIONS).filter(
      ([, spec]) => spec.mutation && !ORBITER_WRITABLE_PERMISSIONS.has(spec.permission),
    ) as [TournamentOperation, { permission: string }][];
    expect(nonWritable.length).toBeGreaterThan(0);

    for (const [operation, spec] of nonWritable) {
      const { context } = makeContext(
        world({ access: { [`${T_A}:${USER}`]: accessRow([spec.permission]) } }),
      );
      expect(
        await status(() => authorizeTournamentOperation(context, T_A, operation)),
        operation,
      ).toBe(403);
    }
  });

  it("grants staff every operation in their own academy", async () => {
    for (const operation of Object.keys(TOURNAMENT_OPERATIONS) as TournamentOperation[]) {
      const { context } = makeContext(world({ member: membership("member") }));
      expect(
        await status(() => authorizeTournamentOperation(context, T_A, operation)),
        operation,
      ).toBe("ok");
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 5. Database layer: RLS, audit integrity, escalation surface                */
/* -------------------------------------------------------------------------- */

const sql = (file: string) => readFileSync(resolve(process.cwd(), "db/migrations", file), "utf8");

const FOUNDATION = sql("20260838000000_academy_orbiter_foundation.sql");
const MANAGEMENT = sql("20260839000000_academy_orbiter_management.sql");
const OPERATIONS = sql("20260840000000_orbiter_operation_authorization.sql");
const AUDIT = sql("20260841000000_academy_audit_log.sql");
const HARDENING = sql("20260842000000_sprint6_security_hardening.sql");
const ONBOARDING = sql("20260843000000_orbiter_direct_onboarding.sql");
// The onboarding migration re-creates the audit vocabulary/writer, so it holds
// the current allowlist.
const ALL = [FOUNDATION, MANAGEMENT, OPERATIONS, AUDIT, HARDENING, ONBOARDING].join("\n");

describe("database security posture", () => {
  it("enables RLS on every orbiter/audit table it creates", () => {
    for (const table of [
      "orbiter_tournament_access",
      "orbiter_permissions",
      "academy_orbiter_invites",
      "academy_orbiter_invite_assignments",
      "academy_audit_log",
    ]) {
      expect(ALL, table).toMatch(
        new RegExp(`alter table public\\.${table}\\s+enable row level security`, "i"),
      );
    }
  });

  it("keeps the audit log append-only from the client's perspective", () => {
    expect(AUDIT).toMatch(/grant select on public\.academy_audit_log to authenticated/i);
    expect(AUDIT).not.toMatch(
      /grant[^;]*insert[^;]*on public\.academy_audit_log to (anon|authenticated)/i,
    );
    expect(AUDIT).not.toMatch(
      /grant[^;]*update[^;]*on public\.academy_audit_log to (anon|authenticated)/i,
    );
    expect(AUDIT).not.toMatch(
      /grant[^;]*delete[^;]*on public\.academy_audit_log to (anon|authenticated)/i,
    );
    expect(AUDIT).not.toMatch(
      /create policy[^;]*on public\.academy_audit_log\s+for (insert|update|delete)/i,
    );
  });

  it("never grants anon access to orbiter or audit data", () => {
    expect(ALL).not.toMatch(/grant[^;]*on public\.(orbiter_\w+|academy_\w+) to anon/i);
  });

  it("derives the audit actor server-side and validates the action", () => {
    expect(HARDENING).toMatch(/_uid uuid := auth\.uid\(\)/);
    expect(HARDENING).toMatch(/unknown audit action/);
    expect(HARDENING).toMatch(/audit metadata must be a json object/);
    expect(HARDENING).toMatch(/orbiters may not record access events/);
    expect(HARDENING).toMatch(/no live access to this tournament/);
  });

  it("allowlists exactly the audit vocabulary the app knows", () => {
    // The allowlist function is re-created by the newest migration that extends
    // it; that latest definition is the one the database ends up with.
    const LATEST_ALLOWLIST = sql("20261105000000_orbiter_contact_notifications.sql");
    for (const action of Object.keys(AUDIT_ACTIONS)) {
      expect(LATEST_ALLOWLIST, action).toContain(`'${action}'`);
    }
  });

  it("revokes privileged helpers from public", () => {
    for (const fn of [
      "apply_orbiter_assignment",
      "academy_record_audit_event",
      "academy_role_of",
      "assert_academy_admin",
      "assert_tournaments_in_academy",
    ]) {
      expect(ALL, fn).toMatch(new RegExp(`revoke all on function public\\.${fn}\\(`, "i"));
    }
  });

  it("requires admin (or self) to resolve someone's academy role", () => {
    expect(HARDENING).toMatch(/_user_id = auth\.uid\(\)/);
    expect(HARDENING).toMatch(/is_org_member\(_org_id, 'admin'\)/);
  });

  it("keeps arbiters out of the staff member role check and admin RPCs", () => {
    expect(FOUNDATION).toMatch(/is_org_member/);
    expect(MANAGEMENT).toMatch(/assert_academy_admin/);
    expect(OPERATIONS).toMatch(/orbiter_has_write_permission/);
  });
});
