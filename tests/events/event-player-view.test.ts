import { describe, expect, it } from "vitest";
import { eventPlayerView, isUnassignedPlayer } from "@/components/events/event-player-view";
import type { EventPoolPlayer } from "@/lib/events/event-player-pool";

const player = (key: string, status: string, rating: number): EventPoolPlayer => ({
  key,
  player_id: status === "pending" ? null : key,
  registration_id: key,
  name: key,
  rating,
  federation: null,
  external_id: null,
  avatar_slug: null,
  registration_number: null,
  registration_status: status,
  assignments: [],
});
const pool = [
  player("Amit", "approved", 1240),
  player("Lakshmi", "approved", 1360),
  player("Dileep", "approved", 0),
  player("Anjali", "pending", 0),
  player("Ravi", "pending", 0),
];

describe("event Players display model", () => {
  it("separates the reference's three unassigned players from two awaiting approval", () => {
    expect(pool.filter(isUnassignedPlayer)).toHaveLength(3);
    expect(eventPlayerView(pool, "", "awaiting", "name", 1).map((p) => p.key)).toEqual([
      "Anjali",
      "Ravi",
    ]);
    expect(eventPlayerView(pool, "", "unassigned", "name", 1).map((p) => p.key)).toEqual([
      "Amit",
      "Dileep",
      "Lakshmi",
    ]);
  });
  it("sorts ratings for display without mutating the original pool", () => {
    expect(eventPlayerView(pool, "", "all", "rating", -1)[0]?.key).toBe("Lakshmi");
    expect(pool[0]?.key).toBe("Amit");
    expect(pool.every((p) => p.assignments.length === 0)).toBe(true);
  });
});
