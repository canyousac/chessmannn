import { describe, expect, it } from "vitest";
import {
  clearVisible,
  dedupePlayers,
  diffMembership,
  duplicateName,
  filterPlayers,
  mergePlayerIds,
  planEnrollment,
  selectAllVisible,
  sortPlayers,
  toggleSelection,
} from "@/services/club/enrollment-sources";
import type { PlayerSummary } from "@/services/club/clubs.types";

const p = (over: Partial<PlayerSummary> & { id: string }): PlayerSummary => ({
  name: `Player ${over.id}`,
  rating: 1500,
  federation: null,
  club_id: null,
  club_name: null,
  player_type: "generic",
  ...over,
});

const roster: PlayerSummary[] = [
  p({ id: "a", name: "Anju", rating: 1800, federation: "IND", club_id: "c1", club_name: "Alpha" }),
  p({ id: "b", name: "Bala", rating: 1600, federation: "USA", player_type: "fide" }),
  p({ id: "c", name: "Chitra", rating: 2000, federation: "IND", club_id: "c2", club_name: "Beta" }),
  p({ id: "d", name: "Deepak", rating: 1200, player_type: "cfc" }),
];

describe("mergePlayerIds / dedupePlayers", () => {
  it("merges sources and removes duplicates, preserving order", () => {
    expect(mergePlayerIds(["a", "b"], ["b", "c"], ["a"])).toEqual(["a", "b", "c"]);
  });

  it("ignores empty ids", () => {
    expect(mergePlayerIds(["", "a"])).toEqual(["a"]);
  });

  it("dedupes player rows by id", () => {
    expect(dedupePlayers([roster[0], roster[1], roster[0]]).map((x) => x.id)).toEqual(["a", "b"]);
  });
});

describe("planEnrollment", () => {
  it("skips already enrolled players (no duplicate enrollments)", () => {
    const plan = planEnrollment(["a", "b", "b", "c"], new Set(["b"]));
    expect(plan.toEnroll).toEqual(["a", "c"]);
    expect(plan.alreadyEnrolled).toEqual(["b"]);
  });

  it("returns nothing to enroll when the whole list is already on the roster", () => {
    expect(planEnrollment(["a", "b"], new Set(["a", "b"])).toEnroll).toEqual([]);
  });

  it("is idempotent when applied twice", () => {
    const enrolled = new Set<string>();
    const first = planEnrollment(["a", "b"], enrolled);
    first.toEnroll.forEach((id) => enrolled.add(id));
    expect(planEnrollment(["a", "b"], enrolled).toEnroll).toEqual([]);
  });
});

describe("diffMembership", () => {
  it("computes added/removed/unchanged for bulk replace", () => {
    const d = diffMembership(["a", "b", "c"], ["b", "c", "d"]);
    expect(d.added).toEqual(["d"]);
    expect(d.removed).toEqual(["a"]);
    expect(d.unchanged).toEqual(["b", "c"]);
  });

  it("handles duplicate input ids", () => {
    const d = diffMembership(["a", "a"], ["a", "b", "b"]);
    expect(d.added).toEqual(["b"]);
    expect(d.removed).toEqual([]);
  });
});

describe("filterPlayers", () => {
  it("filters by name search, case insensitive", () => {
    expect(filterPlayers(roster, { search: "an" }).map((x) => x.id)).toEqual(["a"]);
  });

  it("filters by club, federation, rating range and type", () => {
    expect(filterPlayers(roster, { clubId: "c2" }).map((x) => x.id)).toEqual(["c"]);
    expect(filterPlayers(roster, { federation: "ind" }).map((x) => x.id)).toEqual(["a", "c"]);
    expect(filterPlayers(roster, { ratingMin: 1600, ratingMax: 1900 }).map((x) => x.id)).toEqual([
      "a",
      "b",
    ]);
    expect(filterPlayers(roster, { playerType: "cfc" }).map((x) => x.id)).toEqual(["d"]);
  });

  it("filters by enrollment state", () => {
    const enrolled = new Set(["a", "c"]);
    expect(filterPlayers(roster, { enrollment: "enrolled" }, enrolled).map((x) => x.id)).toEqual([
      "a",
      "c",
    ]);
    expect(
      filterPlayers(roster, { enrollment: "not_enrolled" }, enrolled).map((x) => x.id),
    ).toEqual(["b", "d"]);
    expect(filterPlayers(roster, { enrollment: "all" }, enrolled)).toHaveLength(4);
  });

  it("combines filters", () => {
    expect(filterPlayers(roster, { federation: "IND", ratingMin: 1900 }).map((x) => x.id)).toEqual([
      "c",
    ]);
  });
});

describe("sortPlayers", () => {
  it("orders by rating desc then name", () => {
    expect(sortPlayers(roster).map((x) => x.id)).toEqual(["c", "a", "b", "d"]);
  });
});

describe("selection helpers", () => {
  it("toggles, selects all visible, and clears visible", () => {
    let sel = toggleSelection(new Set<string>(), "a");
    expect([...sel]).toEqual(["a"]);
    sel = toggleSelection(sel, "a");
    expect(sel.size).toBe(0);
    sel = selectAllVisible(sel, roster);
    expect(sel.size).toBe(4);
    sel = clearVisible(sel, [roster[0]]);
    expect(sel.has("a")).toBe(false);
    expect(sel.size).toBe(3);
  });

  it("does not mutate the input set", () => {
    const original = new Set(["a"]);
    toggleSelection(original, "b");
    expect(original.size).toBe(1);
  });
});

describe("duplicateName", () => {
  it("appends (copy) and avoids collisions", () => {
    expect(duplicateName("Team A", [])).toBe("Team A (copy)");
    expect(duplicateName("Team A", ["Team A (copy)"])).toBe("Team A (copy 2)");
    expect(duplicateName("Team A", ["team a (copy)", "Team A (copy 2)"])).toBe("Team A (copy 3)");
  });
});

describe("performance", () => {
  it("filters and plans 10k+ players quickly", () => {
    const many: PlayerSummary[] = Array.from({ length: 12000 }, (_, i) =>
      p({ id: `p${i}`, name: `Player ${i}`, rating: 800 + (i % 1600) }),
    );
    const enrolled = new Set(many.filter((_, i) => i % 2 === 0).map((x) => x.id));
    const started = Date.now();
    const filtered = filterPlayers(many, { ratingMin: 1500, enrollment: "not_enrolled" }, enrolled);
    const plan = planEnrollment(
      filtered.map((x) => x.id),
      enrolled,
    );
    expect(Date.now() - started).toBeLessThan(1000);
    expect(plan.alreadyEnrolled).toHaveLength(0);
    expect(plan.toEnroll.length).toBe(filtered.length);
  });
});
