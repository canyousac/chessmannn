/**
 * Event / section read rules, judged in the record's OWN organization.
 * Regression: a user whose oldest membership was an Arbiter seat in another
 * organization got "Couldn't load this event" for a valid event grant.
 */
import { describe, expect, it } from "vitest";
import {
  decideEventRead,
  decideSectionRead,
  orbiterOpenableEventIds,
} from "@/services/academy/event-access";
import { liveCrossOrgGrants } from "@/services/academy/cross-org-assignments";

const EVENT = "evt-c";
const sections = [
  { id: "t1", eventId: EVENT },
  { id: "t2", eventId: EVENT },
];

describe("decideEventRead", () => {
  it("Arbiter with no own academy opens an event assigned to them", () => {
    const d = decideEventRead({
      eventId: EVENT,
      standing: { kind: "none", grantedEventIds: [EVENT], tournaments: sections },
      globalAdmin: false,
    });
    expect(d).toEqual({ allowed: true, sectionIds: ["t1", "t2"] });
  });

  it("academy owner who is an Arbiter in the host org sees the event and its sections", () => {
    const d = decideEventRead({
      eventId: EVENT,
      standing: { kind: "orbiter", visibleEventIds: [EVENT], tournaments: sections },
      globalAdmin: false,
    });
    expect(d).toEqual({ allowed: true, sectionIds: ["t1", "t2"] });
  });

  it("only the authorized sections are returned", () => {
    const d = decideEventRead({
      eventId: EVENT,
      standing: {
        kind: "orbiter",
        visibleEventIds: [EVENT],
        tournaments: [{ id: "t1", eventId: EVENT }],
      },
      globalAdmin: false,
    });
    expect(d).toEqual({ allowed: true, sectionIds: ["t1"] });
  });

  it("tournament-only grant without membership does not open the event shell", () => {
    const d = decideEventRead({
      eventId: EVENT,
      standing: { kind: "none", grantedEventIds: [], tournaments: [{ id: "t1", eventId: EVENT }] },
      globalAdmin: false,
    });
    expect(d.allowed).toBe(false);
  });

  it("unassigned user is rejected", () => {
    const d = decideEventRead({
      eventId: EVENT,
      standing: { kind: "none", grantedEventIds: [], tournaments: [] },
      globalAdmin: false,
    });
    expect(d.allowed).toBe(false);
  });

  it("a grant on another event cannot be reused with a manipulated event id", () => {
    const d = decideEventRead({
      eventId: "evt-other-org",
      standing: { kind: "none", grantedEventIds: [EVENT], tournaments: sections },
      globalAdmin: false,
    });
    expect(d.allowed).toBe(false);
    const o = decideEventRead({
      eventId: "evt-other-org",
      standing: { kind: "orbiter", visibleEventIds: [EVENT], tournaments: sections },
      globalAdmin: false,
    });
    expect(o.allowed).toBe(false);
  });

  it("host-organization staff keep full access to every section", () => {
    const d = decideEventRead({ eventId: EVENT, standing: { kind: "staff" }, globalAdmin: false });
    expect(d).toEqual({ allowed: true, sectionIds: null });
  });
});

describe("decideSectionRead", () => {
  it("allows granted sections and rejects unauthorized siblings", () => {
    const standing = { kind: "none" as const, tournamentIds: ["t1"] };
    expect(decideSectionRead({ tournamentId: "t1", standing, globalAdmin: false })).toBe(true);
    expect(decideSectionRead({ tournamentId: "t2", standing, globalAdmin: false })).toBe(false);
  });

  it("staff of the host organization can read any section", () => {
    expect(
      decideSectionRead({ tournamentId: "t9", standing: { kind: "staff" }, globalAdmin: false }),
    ).toBe(true);
  });
});

describe("revoked and expired grants", () => {
  it("are dropped before any access decision", () => {
    const base = { organization_id: "org-b", tournament_id: null, event_id: EVENT };
    const rows = [
      { ...base, status: "revoked", expires_at: null, orbiter_permissions: [] },
      { ...base, status: "active", expires_at: "2000-01-01T00:00:00Z", orbiter_permissions: [] },
    ];
    // Missing home organization (null) must not error.
    const live = liveCrossOrgGrants(rows as never, null);
    expect(live).toHaveLength(0);
  });
});

describe("tournament-only Arbiter inside the host organization", () => {
  // Live grants of an Arbiter seated in the host org: one tournament (t1,
  // whose parent is EVENT), no event-level grant.
  const liveGrants = [{ event_id: null, tournament_id: "t1" }];
  const openable = orbiterOpenableEventIds(liveGrants);
  const standing = {
    kind: "orbiter" as const,
    visibleEventIds: openable,
    tournaments: [{ id: "t1", eventId: EVENT }],
  };

  it("cannot open the parent event", () => {
    expect(openable).toEqual([]);
    expect(decideEventRead({ eventId: EVENT, standing, globalAdmin: false }).allowed).toBe(false);
  });

  it("can still open the assigned tournament directly", () => {
    expect(
      decideSectionRead({
        tournamentId: "t1",
        standing: { kind: "orbiter", tournamentIds: ["t1"] },
        globalAdmin: false,
      }),
    ).toBe(true);
  });

  it("cannot open sibling tournaments", () => {
    expect(
      decideSectionRead({
        tournamentId: "t2",
        standing: { kind: "orbiter", tournamentIds: ["t1"] },
        globalAdmin: false,
      }),
    ).toBe(false);
  });

  it("an explicit event-level grant does open the event", () => {
    const ids = orbiterOpenableEventIds([{ event_id: EVENT }, { event_id: null }]);
    expect(ids).toEqual([EVENT]);
    expect(
      decideEventRead({
        eventId: EVENT,
        standing: { kind: "orbiter", visibleEventIds: ids, tournaments: sections },
        globalAdmin: false,
      }),
    ).toEqual({ allowed: true, sectionIds: ["t1", "t2"] });
  });

  it("revoked or expired event grants never reach the openable list", () => {
    const base = { organization_id: "org-b", tournament_id: null, event_id: EVENT };
    const live = liveCrossOrgGrants(
      [
        { ...base, status: "revoked", expires_at: null, orbiter_permissions: [] },
        { ...base, status: "active", expires_at: "2000-01-01T00:00:00Z", orbiter_permissions: [] },
      ] as never,
      null,
    );
    expect(orbiterOpenableEventIds(live)).toEqual([]);
  });
});
