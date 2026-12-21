/**
 * Event-aware Arbiter access: the TypeScript mirror of the resolution rules in
 * migration 20260876000000_orbiter_event_access.sql. Event-derived access is
 * resolved from the LIVE Event -> Tournament relation, so attaching, detaching
 * or moving a tournament changes access with no assignment rewrite.
 */

import { describe, expect, it } from "vitest";
import {
  describeOrbiterAccess,
  groupAccessOptions,
  mergeOrbiterAccessRecords,
  resolveAccessibleTournamentIds,
  targetKey,
  targetKindOf,
} from "@/services/academy/orbiter-event-access";
import {
  buildAssignmentPlan,
  toRpcAssignments,
  validateAssignments,
} from "@/services/academy/orbiter-management";

const ACADEMY = "academy-1";
const EVENT = "event-1";
const OTHER_EVENT = "event-2";

const tournament = (id: string, eventId: string | null) => ({
  id,
  name: id,
  academyId: ACADEMY,
  eventId,
});

describe("assignment targets", () => {
  it("accepts exactly one target and rejects none or both", () => {
    expect(targetKindOf({ eventId: EVENT })).toBe("event");
    expect(targetKindOf({ tournamentId: "t1" })).toBe("tournament");
    expect(targetKindOf({})).toBeNull();
    expect(targetKindOf({ eventId: EVENT, tournamentId: "t1" })).toBeNull();
    expect(targetKey({ eventId: EVENT })).toBe("event:event-1");
    expect(targetKey({ tournamentId: "t1" })).toBe("tournament:t1");
  });

  it("keeps an event assignment and a direct assignment to one of its tournaments distinct", () => {
    const drafts = [
      { eventId: EVENT, permissions: ["players" as const], expiresAt: null },
      { tournamentId: "t1", permissions: ["players" as const], expiresAt: null },
    ];
    expect(validateAssignments(drafts).ok).toBe(true);
    expect(buildAssignmentPlan([], drafts).upserts).toHaveLength(2);
    expect(toRpcAssignments(drafts)).toEqual([
      { event_id: EVENT, expires_at: null, permissions: ["players"] },
      { tournament_id: "t1", expires_at: null, permissions: ["players"] },
    ]);
  });

  it("rejects an assignment with no target or with both", () => {
    expect(validateAssignments([{ permissions: ["players" as const], expiresAt: null }]).ok).toBe(
      false,
    );
    expect(
      validateAssignments([
        {
          eventId: EVENT,
          tournamentId: "t1",
          permissions: ["players" as const],
          expiresAt: null,
        },
      ]).ok,
    ).toBe(false);
  });
});

describe("selector grouping", () => {
  it("never repeats an event's tournament in the standalone section", () => {
    const grouped = groupAccessOptions(
      [{ id: EVENT, name: "Castle & Coffee" }],
      [tournament("t1", EVENT), tournament("t2", EVENT), tournament("t3", null)],
    );
    expect(grouped.events).toEqual([{ id: EVENT, name: "Castle & Coffee", tournamentCount: 2 }]);
    expect(grouped.standalone.map((t) => t.id)).toEqual(["t3"]);
  });

  it("treats a tournament whose event is outside the academy list as standalone", () => {
    const grouped = groupAccessOptions([], [tournament("t1", "foreign-event")]);
    expect(grouped.standalone.map((t) => t.id)).toEqual(["t1"]);
  });
});

describe("read-time resolution", () => {
  const assignments = [{ eventId: EVENT }];

  it("an assigned event covers the tournaments currently attached to it", () => {
    const ids = resolveAccessibleTournamentIds(assignments, [
      { id: "t1", eventId: EVENT },
      { id: "t2", eventId: EVENT },
      { id: "t3", eventId: OTHER_EVENT },
      { id: "t4", eventId: null },
    ]);
    expect([...ids].sort()).toEqual(["t1", "t2"]);
  });

  it("detaching a tournament removes inherited access; attaching grants it", () => {
    expect(
      resolveAccessibleTournamentIds(assignments, [{ id: "t1", eventId: null }]).has("t1"),
    ).toBe(false);
    expect(
      resolveAccessibleTournamentIds(assignments, [{ id: "t9", eventId: EVENT }]).has("t9"),
    ).toBe(true);
  });

  it("moving a tournament to another event moves the access with it", () => {
    const ids = resolveAccessibleTournamentIds(assignments, [{ id: "t1", eventId: OTHER_EVENT }]);
    expect(ids.has("t1")).toBe(false);
  });

  it("keeps a direct assignment when its tournament belongs to an event", () => {
    const ids = resolveAccessibleTournamentIds(
      [{ tournamentId: "t1" }],
      [{ id: "t1", eventId: OTHER_EVENT }],
    );
    expect(ids.has("t1")).toBe(true);
  });

  it("removing the direct assignment leaves event-derived access intact", () => {
    const ids = resolveAccessibleTournamentIds(
      [{ eventId: EVENT }],
      [{ id: "t1", eventId: EVENT }],
    );
    expect(ids.has("t1")).toBe(true);
  });

  it("grants nothing for an unrelated event or an unassigned standalone tournament", () => {
    const ids = resolveAccessibleTournamentIds(assignments, [
      { id: "t3", eventId: OTHER_EVENT },
      { id: "t4", eventId: null },
    ]);
    expect(ids.size).toBe(0);
  });
});

describe("merging the rows that reach one tournament", () => {
  const past = new Date("2020-01-01T00:00:00.000Z").toISOString();
  const future = new Date("2999-01-01T00:00:00.000Z").toISOString();

  it("unions permissions of live contributors and prefers the later expiry", () => {
    const merged = mergeOrbiterAccessRecords([
      { status: "active", expiresAt: future, permissions: ["players"] },
      { status: "active", expiresAt: null, permissions: ["rounds"] },
    ]);
    expect(merged?.status).toBe("active");
    expect(merged?.expiresAt).toBeNull();
    expect(merged?.permissions.sort()).toEqual(["players", "rounds"]);
  });

  it("denies when every contributor is expired or revoked", () => {
    const expired = mergeOrbiterAccessRecords([
      { status: "active", expiresAt: past, permissions: ["players"] },
    ]);
    expect(expired && expired.expiresAt).toBe(past);
    const revoked = mergeOrbiterAccessRecords([
      { status: "revoked", expiresAt: null, permissions: ["players"] },
    ]);
    expect(revoked?.status).toBe("revoked");
    expect(mergeOrbiterAccessRecords([])).toBeNull();
  });
});

describe("display", () => {
  it("labels events with their live tournament count and hides dead assignments", () => {
    const lines = describeOrbiterAccess(
      [
        { eventId: EVENT, name: "Castle & Coffee", status: "active", expiresAt: null },
        { tournamentId: "t9", name: "More Than 60 Players", status: "active", expiresAt: null },
        { tournamentId: "t8", name: "Revoked One", status: "revoked", expiresAt: null },
      ],
      { tournamentCountByEvent: new Map([[EVENT, 2]]) },
    );
    expect(lines).toEqual([
      { kind: "event", label: "Castle & Coffee", detail: "2 tournaments" },
      { kind: "tournament", label: "More Than 60 Players", detail: null },
    ]);
  });
});
