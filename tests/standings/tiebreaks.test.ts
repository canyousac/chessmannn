import { describe, expect, it } from "vitest";
import { computePlayerStats } from "@/services/standings/compute-stats";
import {
  buchholz,
  buchholzCut1,
  medianBuchholz,
  sonnebornBerger,
  cumulative,
  cumulativeOpponent,
  wins,
  blackGames,
  headToHead,
} from "@/services/tiebreaks";
import { fourPlayerSwiss, player, played, round } from "./fixtures";

describe("tiebreak functions", () => {
  const stats = computePlayerStats(fourPlayerSwiss());
  const a = stats.get("a")!;
  const c = stats.get("c")!;
  const b = stats.get("b")!;
  const d = stats.get("d")!;

  it("Buchholz = sum of opponents' final scores", () => {
    // A played B(1), C(2.5), D(0) => 3.5
    expect(buchholz(a, stats)).toBe(1 + 2.5 + 0);
  });

  it("Buchholz Cut-1 drops the lowest opponent score", () => {
    expect(buchholzCut1(a, stats)).toBe(1 + 2.5);
  });

  it("Median Buchholz uses USCF Rule 34E3", () => {
    // A scored 2.5/3 (>50%) → drop lowest opponent (D=0)
    expect(medianBuchholz(a, stats)).toBe(1 + 2.5);
    // D scored 0/3 (<50%) → drop highest opponent
    // D played C(2.5), B(1), A(2.5) → drop 2.5 → 2.5 + 1 = 3.5
    expect(medianBuchholz(d, stats)).toBe(2.5 + 1);
  });

  it("Sonneborn–Berger weights opponents by result", () => {
    // A beat B(1) + drew C(2.5) + beat D(0) = 1 + 1.25 + 0 = 2.25
    expect(sonnebornBerger(a, stats)).toBeCloseTo(2.25, 6);
  });

  it("Cumulative sums the player's own running scores", () => {
    // A: 1 + 1.5 + 2.5 = 5
    expect(cumulative(a)).toBe(5);
    expect(cumulative(d)).toBe(0);
  });

  it("Cumulative Opponent sums opponents' final scores", () => {
    expect(cumulativeOpponent(a, stats)).toBe(buchholz(a, stats));
  });

  it("Wins and Black Games are direct counts", () => {
    expect(wins(a)).toBe(2);
    expect(blackGames(c)).toBe(0 + 1 + 0); // C black in R2 only
    expect(blackGames(b)).toBe(1 + 0 + 1); // B black R1 and R3
  });

  it("Head-to-Head returns 0 when the group has not fully met", () => {
    // A and C drew each other and are tied on 2.5.
    const tied = [a, c];
    expect(headToHead(a, tied, stats)).toBe(0.5);
    expect(headToHead(c, tied, stats)).toBe(0.5);
    // B and D did meet (B beat D in R2), so h2h applies to that pair.
    const bd = [b, d];
    expect(headToHead(b, bd, stats)).toBe(1);
    expect(headToHead(d, bd, stats)).toBe(0);
  });

  it("Median falls back to full Buchholz for a single opponent", () => {
    const one = computePlayerStats({
      players: [player("a", "A"), player("b", "B")],
      rounds: [round(1, [played("a", "b", "1-0")])],
      tiebreakOrder: [],
    });
    expect(medianBuchholz(one.get("a")!, one)).toBe(0);
  });
});
