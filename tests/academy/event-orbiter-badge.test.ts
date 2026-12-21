import { describe, expect, it } from "vitest";
import {
  EMPTY_WORKSPACE_ACCESS,
  hasOrbiterEventGrant,
  type WorkspaceAccessView,
} from "@/services/academy/workspace-capabilities";

function view(overrides: Partial<WorkspaceAccessView>): WorkspaceAccessView {
  return { ...EMPTY_WORKSPACE_ACCESS, ...overrides };
}

describe("event card Arbiter grant context", () => {
  it("includes external assignments with no home academy", () => {
    const access = view({ role: "orbiter", assignedEventIds: ["external-event"] });
    expect(hasOrbiterEventGrant(access, "external-event")).toBe(true);
    expect(hasOrbiterEventGrant(access, "unassigned-event")).toBe(false);
  });

  it("includes an owner's external assignment but not their membership-only event", () => {
    const access = view({ role: "owner", assignedEventIds: ["external-event"] });
    expect(hasOrbiterEventGrant(access, "external-event")).toBe(true);
    expect(hasOrbiterEventGrant(access, "own-event")).toBe(false);
  });

  it.each(["owner", "admin", "member"] as const)(
    "%s membership alone does not imply an Arbiter grant",
    (role) => {
      expect(hasOrbiterEventGrant(view({ role }), "own-event")).toBe(false);
    },
  );

  it("includes same-organization live event grants even without assignment metadata", () => {
    expect(
      hasOrbiterEventGrant(view({ role: "orbiter", eventIds: ["host-event"] }), "host-event"),
    ).toBe(true);
  });

  it("uses actual event grants rather than the global role", () => {
    expect(hasOrbiterEventGrant(view({ role: "orbiter" }), "host-event")).toBe(false);
    expect(
      hasOrbiterEventGrant(view({ role: "member", eventIds: ["host-event"] }), "host-event"),
    ).toBe(true);
  });

  it("does not infer parent event access from a tournament-only grant", () => {
    const access = view({
      role: "orbiter",
      tournaments: [{ id: "t1", slug: "t1", eventId: "parent-event", permissions: ["players"] }],
    });
    expect(hasOrbiterEventGrant(access, "parent-event")).toBe(false);
  });

  it("drops badge context when an event grant is no longer in the live workspace", () => {
    const active = view({ assignedEventIds: ["external-event"] });
    expect(hasOrbiterEventGrant(active, "external-event")).toBe(true);
    expect(hasOrbiterEventGrant({ ...active, assignedEventIds: [] }, "external-event")).toBe(false);
  });
});

import { orbiterGrantTournamentIds } from "@/services/academy/workspace-capabilities";

describe("orbiterGrantTournamentIds (existing tournament-level grants)", () => {
  const t = (id: string, eventId: string | null = null) => ({
    id,
    slug: id,
    eventId,
    permissions: ["players" as const],
  });
  it("includes legacy direct tournament grants for a home-academy Arbiter", () => {
    expect(
      orbiterGrantTournamentIds({ role: "orbiter", tournaments: [t("t1", "e1")], eventIds: [] }),
    ).toEqual(["t1"]);
  });
  it("tournament-only grant does not imply the parent event", () => {
    const view = { role: "orbiter" as const, tournaments: [t("t1", "e1")], eventIds: [] };
    expect(hasOrbiterEventGrant(view, "e1")).toBe(false);
  });
  it("includes cross-organization tournament grants for an owner or a user without home academy", () => {
    expect(
      orbiterGrantTournamentIds({
        role: "owner",
        tournaments: [],
        eventIds: [],
        assignedTournaments: [t("x1")],
      }),
    ).toEqual(["x1"]);
    expect(
      orbiterGrantTournamentIds({
        role: null,
        tournaments: [],
        eventIds: [],
        assignedTournaments: [t("x2")],
      }),
    ).toEqual(["x2"]);
  });
  it("never marks own-academy staff tournaments", () => {
    expect(
      orbiterGrantTournamentIds({ role: "owner", tournaments: [t("own")], eventIds: [] }),
    ).toEqual([]);
  });
  it("revoked or expired grants are absent from the live view, so no pill", () => {
    expect(orbiterGrantTournamentIds({ role: "orbiter", tournaments: [], eventIds: [] })).toEqual(
      [],
    );
  });
});
