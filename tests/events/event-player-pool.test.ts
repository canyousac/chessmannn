import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  assignablePlayerIds,
  buildEventPlayerPool,
  decideMove,
  eventPoolCounts,
  filterEventPool,
  type PoolEnrollment,
} from "@/lib/events/event-player-pool";

const enr = (t: string, p: string, name: string): PoolEnrollment => ({
  enrollment_id: `${t}-${p}`,
  tournament_id: t,
  player_id: p,
  name,
  rating: 1500,
  federation: "IND",
  external_id: null,
  avatar_slug: null,
  registration_number: null,
});
const sections = ["blitz", "rapid"];
const pool = buildEventPlayerPool(
  [
    enr("blitz", "p1", "Anand"),
    enr("rapid", "p1", "Anand"),
    enr("rapid", "p2", "Bala"),
    enr("other", "p9", "Foreign"),
  ],
  [
    {
      registration_id: "r1",
      player_id: "p3",
      full_name: "Chitra",
      rating: null,
      federation: null,
      registration_number: "EV-0001",
      status: "approved",
    },
    {
      registration_id: "r2",
      player_id: null,
      full_name: "Deepa",
      rating: null,
      federation: null,
      registration_number: null,
      status: "pending",
    },
    {
      registration_id: "r3",
      player_id: "p2",
      full_name: "Bala",
      rating: null,
      federation: null,
      registration_number: null,
      status: "approved",
    },
  ],
  sections,
);

describe("event player pool", () => {
  it("aggregates sections and event registrations, excluding foreign tournaments", () => {
    expect(pool.map((p) => p.name)).toEqual(["Anand", "Bala", "Chitra", "Deepa"]);
  });
  it("counts each player once and keeps per-section counts", () => {
    expect(eventPoolCounts(pool, sections)).toEqual({
      total: 4,
      unassigned: 2,
      perSection: { blitz: 1, rapid: 2 },
    });
  });
  it("keeps the same player identity across sections", () => {
    expect(pool.find((p) => p.name === "Anand")!.assignments.map((a) => a.tournament_id)).toEqual([
      "blitz",
      "rapid",
    ]);
  });
  it("filters unassigned and searches", () => {
    expect(filterEventPool(pool, "", "unassigned").map((p) => p.name)).toEqual(["Chitra", "Deepa"]);
    expect(filterEventPool(pool, "ev-0001", "all").map((p) => p.name)).toEqual(["Chitra"]);
  });
  it("assigns unassigned players and skips duplicates and records awaiting approval", () => {
    const keys = pool.map((p) => p.key);
    expect(assignablePlayerIds(pool, keys, "blitz")).toEqual({
      ids: ["p2", "p3"],
      skippedNoRecord: 1,
      skippedAlready: 1,
    });
  });
});

describe("move rules", () => {
  const base = {
    fromTournamentId: "blitz",
    toTournamentId: "rapid",
    eventSectionIds: sections,
    targetAlreadyEnrolled: false,
    sourcePairingCount: 0,
  };
  it("allows a clean move", () => expect(decideMove(base)).toEqual({ ok: true }));
  it("blocks duplicates in destination", () =>
    expect(decideMove({ ...base, targetAlreadyEnrolled: true })).toEqual({
      ok: false,
      reason: "already_in_target",
    }));
  it("blocks players with pairings to protect results", () =>
    expect(decideMove({ ...base, sourcePairingCount: 2 })).toEqual({
      ok: false,
      reason: "has_pairings",
    }));
  it("blocks tournaments outside the event", () =>
    expect(decideMove({ ...base, toTournamentId: "other" })).toEqual({
      ok: false,
      reason: "foreign_section",
    }));
});

describe("server enforcement", () => {
  const src = readFileSync("src/services/events/eventPlayerPool.functions.ts", "utf8");
  it("authorizes through the per-tournament gate and never deletes registrations", () => {
    expect(src).toContain("requireSupabaseAuth");
    expect(src).toContain('"players.enroll"');
    expect(src).toContain('"players.unenroll"');
    expect(src).not.toMatch(/from\("registrations"\)[^;]*\.delete\(/);
    expect(src).not.toMatch(/from\("players"\)/);
  });
});
