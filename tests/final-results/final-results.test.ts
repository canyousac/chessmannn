/**
 * Phase 14.1 regression tests — Final Results Engine (ADR-0019).
 *
 * Everything here exercises the pure engine: standings stay immutable, the
 * playoff bracket is read-only input, and no placing is ever persisted.
 */
import { describe, expect, it } from "vitest";
import {
  deriveFinalResults,
  getFinalResultsStatus,
} from "@/services/final-results/final-results.helpers";
import type { FinalResultsStandingsRow } from "@/services/final-results/final-results.types";
import type { PlayoffBundle, PlayoffMatch, PlayoffRound } from "@/services/playoffs/playoffs.types";
import { roundLabelsFor } from "@/services/playoffs/bracket-builder";
import {
  buildFinalResultsReport,
  buildFinalResultsSummaryReport,
} from "@/lib/reports/final-results-reports";
import { reportCellText } from "@/lib/reports/tournament-reports";

const id = (name: string) => `p-${name.toLowerCase()}`;

function standings(names: string[]): FinalResultsStandingsRow[] {
  return names.map((name, i) => ({
    rank: i + 1,
    player_id: id(name),
    name,
    rating: 2000 - i * 10,
    score: names.length - i,
  }));
}

interface MatchSpec {
  white: string;
  black: string;
  /** Winner name, or null for an undecided match. */
  winner: string | null;
}

/**
 * Builds a bracket bundle from a list of rounds (earliest first). Matches are
 * wired to the first board of the next round only as far as the engine needs
 * (`next_match_id === null` marks the final).
 */
function bundle(qualifiers: string[], rounds: MatchSpec[][], status = "completed"): PlayoffBundle {
  const labels = roundLabelsFor(rounds.length);
  const playoffRounds: PlayoffRound[] = rounds.map((specs, r) => {
    const matches: PlayoffMatch[] = specs.map((spec, b) => ({
      id: `m-${r}-${b}`,
      playoff_round_id: `r-${r}`,
      round_number: r + 1,
      board_number: b + 1,
      white_player_id: id(spec.white),
      black_player_id: id(spec.black),
      result: spec.winner ? (spec.winner === spec.white ? "white_win" : "black_win") : null,
      winner_player_id: spec.winner ? id(spec.winner) : null,
      next_match_id: r === rounds.length - 1 ? null : `m-${r + 1}-0`,
      next_slot: r === rounds.length - 1 ? null : b === 0 ? "white" : "black",
      is_bye: false,
      replay_count: 0,
    }));
    return {
      id: `r-${r}`,
      round_number: r + 1,
      label: labels[r],
      status: "completed",
      matches,
    };
  });

  const finalWinner = playoffRounds.at(-1)!.matches[0].winner_player_id;

  return {
    playoff: {
      id: "playoff-1",
      tournament_id: "t-1",
      name: "Championship Playoff",
      type: "single_elimination",
      purpose: "champion",
      status: status as PlayoffBundle["playoff"]["status"],
      bracket_size: qualifiers.length,
      num_rounds: rounds.length,
      champion_player_id: finalWinner,
      notes: null,
      created_at: "2026-07-30T00:00:00Z",
      completed_at: finalWinner ? "2026-07-30T01:00:00Z" : null,
    },
    players: qualifiers.map((name, i) => ({
      id: `pp-${i}`,
      player_id: id(name),
      seed: i + 1,
      name,
      rating: 2000 - i * 10,
      tournament_score: null,
    })),
    rounds: playoffRounds,
    champion_name: finalWinner ? qualifiers.find((n) => id(n) === finalWinner)! : null,
  };
}

// ---------------------------------------------------------------------------
// No playoff
// ---------------------------------------------------------------------------

describe("final results without a playoff", () => {
  const swiss = standings(["A", "B", "C", "D"]);

  it("Swiss only: final results equal the standings", () => {
    const results = deriveFinalResults(swiss, null);
    expect(results.status).toBe("standings_only");
    expect(results.has_playoff).toBe(false);
    expect(results.rows.map((r) => r.name)).toEqual(["A", "B", "C", "D"]);
    expect(results.rows.map((r) => r.final_rank)).toEqual([1, 2, 3, 4]);
    expect(results.champion_name).toBe("A");
  });

  it("Round Robin only: same derivation, standings order preserved", () => {
    const rr = standings(["Ravi", "Meena", "Sunil"]);
    const results = deriveFinalResults(rr, null);
    expect(results.rows.map((r) => [r.final_rank, r.standings_rank])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
  });

  it("does not mutate the standings input", () => {
    const snapshot = JSON.parse(JSON.stringify(swiss));
    deriveFinalResults(swiss, null);
    expect(swiss).toEqual(snapshot);
  });
});

// ---------------------------------------------------------------------------
// Swiss + completed playoff
// ---------------------------------------------------------------------------

describe("final results with a completed playoff", () => {
  const swiss = standings(["Aditya", "Amit", "Ankita", "Bhavana"]);
  const playoff = bundle(
    ["Aditya", "Amit", "Ankita", "Bhavana"],
    [
      [
        { white: "Aditya", black: "Bhavana", winner: "Aditya" },
        { white: "Ankita", black: "Amit", winner: "Ankita" },
      ],
      [{ white: "Aditya", black: "Ankita", winner: "Aditya" }],
    ],
  );

  const results = deriveFinalResults(swiss, playoff);

  it("is final and names the champion and runner-up", () => {
    expect(results.status).toBe("final");
    expect(results.champion_name).toBe("Aditya");
    expect(results.runner_up_name).toBe("Ankita");
    expect(results.standings_winner_name).toBe("Aditya");
  });

  it("ranks champion 1 and runner-up 2", () => {
    expect(results.rows[0]).toMatchObject({ name: "Aditya", final_rank: 1, is_champion: true });
    expect(results.rows[1]).toMatchObject({ name: "Ankita", final_rank: 2, is_runner_up: true });
  });

  it("orders semifinal losers by their Swiss standing", () => {
    expect(results.rows.map((r) => r.name)).toEqual(["Aditya", "Ankita", "Amit", "Bhavana"]);
    expect(results.rows[2].exit.label).toBe("Lost in Semifinal");
    expect(results.rows[3].exit.label).toBe("Lost in Semifinal");
  });

  it("never ranks a finalist below a semifinalist", () => {
    const rank = (name: string) => results.rows.find((r) => r.name === name)!.final_rank;
    expect(rank("Ankita")).toBeLessThan(rank("Amit"));
    expect(rank("Ankita")).toBeLessThan(rank("Bhavana"));
  });

  it("keeps the Swiss standings untouched", () => {
    expect(swiss.map((r) => [r.rank, r.name])).toEqual([
      [1, "Aditya"],
      [2, "Amit"],
      [3, "Ankita"],
      [4, "Bhavana"],
    ]);
    expect(results.rows.map((r) => r.standings_rank)).toEqual([1, 3, 2, 4]);
  });

  it("Round Robin + playoff behaves identically", () => {
    const rr = standings(["Aditya", "Amit", "Ankita", "Bhavana"]);
    expect(deriveFinalResults(rr, playoff).rows.map((r) => r.name)).toEqual([
      "Aditya",
      "Ankita",
      "Amit",
      "Bhavana",
    ]);
  });
});

// ---------------------------------------------------------------------------
// Quarterfinals + non-qualifiers
// ---------------------------------------------------------------------------

describe("quarterfinal ordering and non-qualifiers", () => {
  const swiss = standings(["A", "B", "C", "D", "E", "F", "G", "H"]);
  const playoff = bundle(
    ["A", "B", "C", "D", "E", "F", "G", "H"],
    [
      [
        { white: "A", black: "H", winner: "A" },
        { white: "D", black: "E", winner: "E" },
        { white: "B", black: "G", winner: "B" },
        { white: "C", black: "F", winner: "C" },
      ],
      [
        { white: "A", black: "E", winner: "A" },
        { white: "B", black: "C", winner: "C" },
      ],
      [{ white: "A", black: "C", winner: "C" }],
    ],
  );
  const results = deriveFinalResults(swiss, playoff);

  it("orders by furthest round reached, then Swiss rank", () => {
    expect(results.rows.map((r) => r.name)).toEqual(["C", "A", "B", "E", "D", "F", "G", "H"]);
  });

  it("labels quarterfinal exits", () => {
    const d = results.rows.find((r) => r.name === "D")!;
    expect(d.exit.label).toBe("Lost in Quarterfinal");
    expect(d.qualified).toBe(true);
  });

  it("keeps non-qualifiers below every playoff participant, in Swiss order", () => {
    const swissTop4 = standings(["A", "B", "C", "D", "E", "F", "G", "H"]);
    const small = bundle(
      ["A", "B", "C", "D"],
      [
        [
          { white: "A", black: "D", winner: "A" },
          { white: "B", black: "C", winner: "B" },
        ],
        [{ white: "A", black: "B", winner: "B" }],
      ],
    );
    const out = deriveFinalResults(swissTop4, small);
    expect(out.rows.map((r) => r.name)).toEqual(["B", "A", "C", "D", "E", "F", "G", "H"]);
    expect(out.rows.slice(4).every((r) => !r.qualified)).toBe(true);
    expect(out.rows[4].exit.label).toBe("Did not qualify");
  });
});

// ---------------------------------------------------------------------------
// Pending state
// ---------------------------------------------------------------------------

describe("pending playoff", () => {
  const swiss = standings(["A", "B", "C", "D"]);
  const pending = bundle(
    ["A", "B", "C", "D"],
    [
      [
        { white: "A", black: "D", winner: "A" },
        { white: "B", black: "C", winner: "B" },
      ],
      [{ white: "A", black: "B", winner: null }],
    ],
    "running",
  );

  it("reports pending status", () => {
    expect(getFinalResultsStatus(pending)).toBe("pending");
    expect(getFinalResultsStatus(null)).toBe("standings_only");
  });

  it("never emits partial placings", () => {
    const results = deriveFinalResults(swiss, pending);
    expect(results.status).toBe("pending");
    expect(results.rows).toEqual([]);
    expect(results.champion_name).toBeNull();
    expect(results.pending_reason).toMatch(/still in progress/i);
  });
});

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

describe("final results reports", () => {
  const swiss = standings(["A", "B", "C", "D"]);
  const playoff = bundle(
    ["A", "B", "C", "D"],
    [
      [
        { white: "A", black: "D", winner: "A" },
        { white: "B", black: "C", winner: "C" },
      ],
      [{ white: "A", black: "C", winner: "C" }],
    ],
  );

  it("builds a placings table", () => {
    const table = buildFinalResultsReport(deriveFinalResults(swiss, playoff), "Summer Open");
    expect(table.id).toBe("final-results");
    expect(table.rows[0]).toEqual([
      1,
      { primary: "C", secondary: null, playerId: "p-c" },
      3,
      "2",
      "Champion",
      "Champion",
    ]);
    expect(table.rows[1][4]).toBe("Runner-up");
    expect(table.rows).toHaveLength(4);
  });

  it("builds a pending table without placings", () => {
    const pending = deriveFinalResults(
      swiss,
      bundle(
        ["A", "B", "C", "D"],
        [
          [
            { white: "A", black: "D", winner: "A" },
            { white: "B", black: "C", winner: "C" },
          ],
          [{ white: "A", black: "C", winner: null }],
        ],
        "running",
      ),
    );
    const table = buildFinalResultsReport(pending, "Summer Open");
    expect(table.rows[0]).toEqual(["Status", "Pending"]);
  });

  it("summarises champion and runner-up", () => {
    const table = buildFinalResultsSummaryReport(deriveFinalResults(swiss, playoff), "Summer Open");
    expect(table.rows).toContainEqual(["Champion", "C"]);
    expect(table.rows).toContainEqual(["Runner-up", "A"]);
  });

  it("reports the standings order when there is no playoff", () => {
    const table = buildFinalResultsReport(deriveFinalResults(swiss, null), "Summer Open");
    expect(table.rows.map((r) => reportCellText(r[1]))).toEqual(["A", "B", "C", "D"]);
    expect(table.rows.every((r) => r[4] === "—")).toBe(true);
  });
});
