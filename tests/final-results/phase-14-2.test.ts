import { describe, expect, it } from "vitest";
import { deriveFinalResults } from "@/services/final-results/final-results.helpers";
import { derivePlayoffPreview } from "@/services/final-results/playoff-preview";
import { isPairingResulted, isRoundFullyResulted } from "@/services/round/rounds.schema";

const standings = [
  { rank: 1, player_id: "p1", name: "Ada", score: 3 },
  { rank: 2, player_id: "p2", name: "Bob", score: 2 },
  { rank: 3, player_id: "p3", name: "Cy", score: 1 },
  { rank: 4, player_id: "p4", name: "Dee", score: 0 },
] as never;

describe("Phase 14.2 — Bug 1: byes count toward round completion", () => {
  it("treats a bye board as resulted", () => {
    expect(isPairingResulted({ is_bye: true, result: null })).toBe(true);
    expect(isPairingResulted({ is_bye: false, result: null })).toBe(false);
    expect(isPairingResulted({ is_bye: false, result: { id: "r" } })).toBe(true);
  });

  it("completes a round of games plus one bye", () => {
    expect(
      isRoundFullyResulted([
        { is_bye: false, result: { id: "r1" } },
        { is_bye: true, result: null },
      ]),
    ).toBe(true);
    expect(
      isRoundFullyResulted([
        { is_bye: false, result: null },
        { is_bye: true, result: null },
      ]),
    ).toBe(false);
    expect(isRoundFullyResulted([])).toBe(false);
  });
});

describe("Phase 14.2 — Bug 2: final results gated on tournament completion", () => {
  it("is pending while the tournament is running", () => {
    const r = deriveFinalResults(standings, null, { tournament_status: "running" });
    expect(r.status).toBe("pending");
    expect(r.rows).toEqual([]);
    expect(r.champion_name).toBeNull();
    expect(r.standings_winner_name).toBe("Ada");
  });

  it("emits placings once completed", () => {
    const r = deriveFinalResults(standings, null, { tournament_status: "completed" });
    expect(r.status).toBe("standings_only");
    expect(r.rows).toHaveLength(4);
  });
});

describe("Phase 14.2 — playoff qualification preview", () => {
  it("is null without a playoff", () => {
    expect(
      derivePlayoffPreview(standings, null, {
        status: "running",
        current_round: 2,
        num_rounds: 5,
      }),
    ).toBeNull();
  });
});
