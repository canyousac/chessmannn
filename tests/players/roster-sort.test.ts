import { describe, expect, it } from "vitest";
import { sortRoster } from "@/lib/players/roster-sort";

const rows = [
  {
    player_id: "b",
    seed: 2,
    registration_number: "U9-10",
    is_active: true,
    player: { name: "Zoya", rating: 1600 },
  },
  {
    player_id: "a",
    seed: 1,
    registration_number: "U9-2",
    is_active: true,
    player: { name: "Anjali", rating: 1900 },
  },
  {
    player_id: "c",
    seed: null,
    registration_number: null,
    is_active: false,
    player: { name: "Kavya", rating: null },
  },
];
const ready = (id: string) => id === "a";
const ids = (result: typeof rows) => result.map((row) => row.player_id);

describe("roster display sorting", () => {
  it("sorts names alphabetically", () => {
    expect(ids(sortRoster(rows, "name", "asc", ready))).toEqual(["a", "c", "b"]);
    expect(ids(sortRoster(rows, "name", "desc", ready))).toEqual(["b", "c", "a"]);
  });
  it("sorts registration numbers naturally and keeps missing numbers last", () => {
    expect(ids(sortRoster(rows, "registration", "asc", ready))).toEqual(["a", "b", "c"]);
    expect(ids(sortRoster(rows, "registration", "desc", ready))).toEqual(["b", "a", "c"]);
  });
  it("sorts ratings numerically and keeps missing ratings last", () => {
    expect(ids(sortRoster(rows, "rating", "desc", ready))).toEqual(["a", "b", "c"]);
    expect(ids(sortRoster(rows, "rating", "asc", ready))).toEqual(["b", "a", "c"]);
  });
  it("groups Ready, Not here and Withdrawn with reversible order", () => {
    expect(ids(sortRoster(rows, "status", "asc", ready))).toEqual(["a", "b", "c"]);
    expect(ids(sortRoster(rows, "status", "desc", ready))).toEqual(["c", "b", "a"]);
  });
  it("sorts seeds without changing input order or values", () => {
    expect(ids(sortRoster(rows, "seed", "asc", ready))).toEqual(["a", "b", "c"]);
    expect(ids(sortRoster(rows, "seed", "desc", ready))).toEqual(["b", "a", "c"]);
    expect(ids(rows)).toEqual(["b", "a", "c"]);
    expect(rows.map((row) => row.seed)).toEqual([2, 1, null]);
  });
});
