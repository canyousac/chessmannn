import { describe, expect, it } from "vitest";
import { computePlayerStats } from "@/services/standings/compute-stats";

const base = {
  tiebreakOrder: [] as const,
  players: [
    { id: "anish", name: "Anish", rating: 0 },
    { id: "x", name: "X", rating: 0 },
  ],
};

describe("results against a player removed after the round", () => {
  it("keeps a completed Black win when the White player is no longer enrolled", () => {
    const stats = computePlayerStats({
      ...base,
      rounds: [
        {
          round_number: 1,
          is_scored: true,
          pairings: [
            {
              white_player_id: "ahilan",
              black_player_id: "anish",
              is_bye: false,
              result_code: "0-1",
            },
          ],
        },
      ],
    });
    const a = stats.get("anish")!;
    expect(a.score).toBe(1);
    expect(a.wins).toBe(1);
    expect(a.rounds[0]).toMatchObject({ color: "B", score: 1, pending: false });
  });

  it("still shows pending when no result was recorded", () => {
    const stats = computePlayerStats({
      ...base,
      rounds: [
        {
          round_number: 1,
          is_scored: true,
          pairings: [
            {
              white_player_id: "ahilan",
              black_player_id: "anish",
              is_bye: false,
              result_code: null,
            },
          ],
        },
      ],
    });
    expect(stats.get("anish")!.score).toBe(0);
    expect(stats.get("anish")!.rounds[0].pending).toBe(true);
  });
});
