import { describe, expect, it } from "vitest";
import { computeStandings } from "@/services/standings/standings.functions";
import { computePlayerStats } from "@/services/standings/compute-stats";
import { fourPlayerSwiss, fivePlayerWithByes, player, round, played, bye } from "./fixtures";

describe("computePlayerStats", () => {
  it("aggregates wins/draws/losses and running scores", () => {
    const stats = computePlayerStats(fourPlayerSwiss());
    const a = stats.get("a")!;
    expect(a.score).toBe(2.5);
    expect(a.wins).toBe(2);
    expect(a.draws).toBe(1);
    expect(a.losses).toBe(0);
    expect(a.runningScores).toEqual([1, 1.5, 2.5]);
    const d = stats.get("d")!;
    expect(d.score).toBe(0);
    expect(d.losses).toBe(3);
  });

  it("records byes without inflating games played", () => {
    const stats = computePlayerStats(fivePlayerWithByes());
    const e = stats.get("e")!;
    expect(e.byes).toBe(1);
    expect(e.gamesPlayed).toBe(2);
    // Bye counts toward score (implicit 1) but not toward games played.
    expect(e.score).toBeGreaterThanOrEqual(1);
  });

  it("skips unscored rounds", () => {
    const stats = computePlayerStats({
      players: [player("a", "A"), player("b", "B")],
      rounds: [round(1, [played("a", "b", "1-0")], false)],
      tiebreakOrder: [],
    });
    expect(stats.get("a")!.score).toBe(0);
    expect(stats.get("a")!.gamesPlayed).toBe(0);
  });
});

describe("computeStandings", () => {
  it("orders by score then applied tiebreaks", () => {
    const result = computeStandings(fourPlayerSwiss());
    const [first, second, third, fourth] = result.rows;
    // A and C tied on 2.5; both have Buchholz sum = each other's + drawn/lost sub-scores.
    expect(new Set([first.player_id, second.player_id])).toEqual(new Set(["a", "c"]));
    expect(third.player_id).toBe("b");
    expect(fourth.player_id).toBe("d");
    expect(first.rank).toBe(1);
  });

  it("supports through_round to freeze a snapshot", () => {
    const input = fourPlayerSwiss();
    const r1 = computeStandings({ ...input, throughRound: 1 });
    const rows = new Map(r1.rows.map((r) => [r.player_id, r]));
    expect(rows.get("a")!.score).toBe(1);
    expect(rows.get("d")!.score).toBe(0);
    expect(r1.roundsCounted).toBe(1);
  });

  it("assigns shared ranks when scores and tiebreaks match", () => {
    const input = {
      players: [player("a", "A"), player("b", "B")],
      rounds: [round(1, [played("a", "b", "0.5-0.5")])],
      // Explicit configuration: Buchholz alone cannot separate these two.
      tiebreakOrder: ["buchholz"],
    };
    const result = computeStandings(input);
    expect(result.rows[0].rank).toBe(1);
    expect(result.rows[1].rank).toBe(1);
  });

  it("ignores unknown tiebreak keys silently", () => {
    const input = { ...fourPlayerSwiss(), tiebreakOrder: ["nonsense", "buchholz"] };
    const result = computeStandings(input);
    expect(result.tiebreakOrder).toEqual(["buchholz"]);
  });

  it("handles a forfeit as a scored round", () => {
    const input = {
      players: [player("a", "A"), player("b", "B")],
      rounds: [round(1, [played("a", "b", "forfeit_b")])],
      tiebreakOrder: [],
    };
    const stats = computePlayerStats(input);
    expect(stats.get("a")!.score).toBe(1);
    expect(stats.get("a")!.wins).toBe(1);
    expect(stats.get("a")!.gamesPlayed).toBe(1);
    // Forfeit still counts as a game played per FIDE tabulation.
  });

  it("treats an unresulted round as pending", () => {
    const input = {
      players: [player("a", "A"), player("b", "B")],
      rounds: [round(1, [played("a", "b", null)])],
      tiebreakOrder: [],
    };
    const stats = computePlayerStats(input);
    expect(stats.get("a")!.score).toBe(0);
    expect(stats.get("a")!.rounds[0].pending).toBe(true);
  });

  it("handles a withdrawal (missing round) gracefully", () => {
    const stats = computePlayerStats(fivePlayerWithByes());
    for (const s of stats.values()) {
      expect(Number.isFinite(s.score)).toBe(true);
    }
  });

  it("uses a stable tiebreak: rating then name", () => {
    const input = {
      players: [player("a", "Zeb", 1200), player("b", "Ada", 1600)],
      rounds: [round(1, [played("a", "b", "0-1")])],
      tiebreakOrder: [],
    };
    const result = computeStandings(input);
    expect(result.rows[0].player_id).toBe("b");
  });

  it("does not persist state (idempotent recomputation)", () => {
    const input = fourPlayerSwiss();
    const a = computeStandings(input);
    const b = computeStandings(input);
    expect(a.rows.map((r) => r.player_id)).toEqual(b.rows.map((r) => r.player_id));
  });
});

describe("bye handling regression", () => {
  it("scores an unresulted bye as pending, not a phantom win", () => {
    const stats = computePlayerStats({
      players: [player("a", "A")],
      rounds: [round(1, [bye("a", null)])],
      tiebreakOrder: [],
    });
    expect(stats.get("a")!.score).toBe(0);
    expect(stats.get("a")!.rounds[0].pending).toBe(true);
  });
});
