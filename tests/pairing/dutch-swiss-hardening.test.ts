import { describe, expect, it } from "vitest";
import { DutchSwissProvider, type PairingCandidate } from "@/lib/pairing";
import { buildPairingCandidates, type HistoryRound } from "@/services/round/pairing-history";
import { validatePairingSet } from "@/services/round/rounds.schema";
import { tryBracketConfiguration } from "@/lib/pairing/dutch/brackets";
import { toEnginePlayer } from "@/lib/pairing/dutch/types";
import { createDutchSwissPairings } from "@/lib/pairing/dutch/engine";

/**
 * Phase 16.1 — hardening regression suite (ADR-0023).
 *
 * Guards the engine invariants that the Phase 16.0 audit found broken:
 * coverage of large odd fields, deterministic rematch repair, populated float
 * history, the last-round criterion C3, C.11 as a hard constraint, and a
 * production validator that rejects an incomplete proposal.
 */

function roster(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    player_id: `p${String(i + 1).padStart(4, "0")}`,
    name: `Player ${i + 1}`,
    rating: 2400 - (i % 800),
    seed: i + 1,
    has_received_bye: false,
    is_active: true,
  }));
}

function playTournament(n: number, rounds: number, totalRounds = rounds) {
  const players = roster(n);
  const history: HistoryRound[] = [];
  const proposals = [];

  for (let round = 1; round <= rounds; round++) {
    const candidates: PairingCandidate[] = buildPairingCandidates(players, history);
    const proposal = DutchSwissProvider.generate({
      tournament_id: "t",
      round_number: round,
      candidates,
      allow_repeat_opponents: false,
      total_rounds: totalRounds,
    });
    proposals.push({ round, candidates, proposal });
    history.push({
      round_number: round,
      pairings: proposal.pairings.map((p) => ({
        white_player_id: p.white_player_id,
        black_player_id: p.black_player_id,
        is_bye: p.is_bye,
        // Deterministic result model: White always wins.
        result_code: p.is_bye ? "bye" : "1-0",
      })),
    });
  }
  return { players, history, proposals };
}

describe.each([
  [51, 7],
  [101, 7],
  [100, 7],
  [301, 7],
  [300, 7],
])("large field: %i players", (n, rounds) => {
  const { proposals } = playTournament(n, rounds);

  it("seats every active player exactly once in every round", () => {
    for (const { proposal } of proposals) {
      const seen = new Set<string>();
      for (const p of proposal.pairings) {
        for (const id of [p.white_player_id, p.black_player_id]) {
          if (!id) continue;
          expect(seen.has(id)).toBe(false);
          seen.add(id);
        }
      }
      expect(seen.size).toBe(n);
    }
  });

  it("awards exactly one bye on odd fields and none on even fields", () => {
    for (const { proposal } of proposals) {
      const byes = proposal.pairings.filter((p) => p.is_bye);
      expect(byes.length).toBe(n % 2);
      expect(proposal.bye_player_id).toBe(n % 2 === 1 ? byes[0].white_player_id : null);
      // Never both paired and byed.
      if (proposal.bye_player_id) {
        const seatedElsewhere = proposal.pairings.filter(
          (p) =>
            !p.is_bye && [p.white_player_id, p.black_player_id].includes(proposal.bye_player_id),
        );
        expect(seatedElsewhere).toEqual([]);
      }
    }
  });

  it("passes the production validator with full coverage enforced", () => {
    for (const { candidates, proposal } of proposals) {
      const eligible = new Set(candidates.map((c) => c.player_id));
      expect(
        validatePairingSet(proposal.pairings, eligible, { requireFullCoverage: true }),
      ).toEqual([]);
    }
  });

  it("never repeats an opponent, and reports any forced repeat", () => {
    const met = new Set<string>();
    for (const { proposal } of proposals) {
      expect(proposal.metadata?.forced_repeats).toEqual([]);
      for (const p of proposal.pairings) {
        if (p.is_bye) continue;
        const key = [p.white_player_id, p.black_player_id].sort().join("|");
        expect(met.has(key)).toBe(false);
        met.add(key);
      }
    }
  });

  it("numbers boards consecutively from 1", () => {
    for (const { proposal } of proposals) {
      expect(proposal.pairings.map((p) => p.board_number)).toEqual(
        proposal.pairings.map((_, i) => i + 1),
      );
    }
  });
});

describe("deterministic output", () => {
  it("produces byte-identical rounds for identical input at 500 and 1000 players", () => {
    for (const n of [500, 1000]) {
      const a = playTournament(n, 5);
      const b = playTournament(n, 5);
      expect(JSON.stringify(a.proposals.map((x) => x.proposal))).toEqual(
        JSON.stringify(b.proposals.map((x) => x.proposal)),
      );
      for (const { proposal } of a.proposals) {
        const seen = new Set(
          proposal.pairings.flatMap((p) => [p.white_player_id, p.black_player_id]).filter(Boolean),
        );
        expect(seen.size).toBe(n);
      }
    }
  });
});

describe("rematch avoidance", () => {
  it("repairs a rematch that a greedy pass would have accepted", () => {
    // Four players; the natural score-order pairing forces a rematch that the
    // exhaustive repair can resolve by swapping opponents between boards.
    const candidates: PairingCandidate[] = [
      {
        player_id: "a",
        name: "A",
        rating: 2000,
        seed: 1,
        score: 1,
        opponents: ["b"],
        colors: ["W"],
        has_received_bye: false,
      },
      {
        player_id: "b",
        name: "B",
        rating: 1900,
        seed: 2,
        score: 1,
        opponents: ["a"],
        colors: ["B"],
        has_received_bye: false,
      },
      {
        player_id: "c",
        name: "C",
        rating: 1800,
        seed: 3,
        score: 0,
        opponents: ["d"],
        colors: ["W"],
        has_received_bye: false,
      },
      {
        player_id: "d",
        name: "D",
        rating: 1700,
        seed: 4,
        score: 0,
        opponents: ["c"],
        colors: ["B"],
        has_received_bye: false,
      },
    ];
    const proposal = DutchSwissProvider.generate({
      tournament_id: "t",
      round_number: 2,
      candidates,
      allow_repeat_opponents: false,
      total_rounds: 3,
    });
    const met = proposal.pairings
      .filter((p) => !p.is_bye)
      .map((p) => [p.white_player_id, p.black_player_id].sort().join("|"));
    expect(met).not.toContain("a|b");
    expect(met).not.toContain("c|d");
    expect(proposal.metadata?.forced_repeats).toEqual([]);
  });

  it("reports a rematch that is mathematically unavoidable", () => {
    // Two players who have already met: no rematch-free round exists.
    const candidates: PairingCandidate[] = [
      {
        player_id: "a",
        name: "A",
        rating: 2000,
        seed: 1,
        score: 1,
        opponents: ["b"],
        colors: ["W"],
        has_received_bye: false,
      },
      {
        player_id: "b",
        name: "B",
        rating: 1900,
        seed: 2,
        score: 0,
        opponents: ["a"],
        colors: ["B"],
        has_received_bye: false,
      },
    ];
    const proposal = DutchSwissProvider.generate({
      tournament_id: "t",
      round_number: 2,
      candidates,
      allow_repeat_opponents: false,
      total_rounds: 2,
    });
    expect(proposal.metadata?.forced_repeats.length).toBe(1);
    expect(proposal.metadata?.forced_repeats[0].reason).toContain("already been played");
  });
});

describe("float history", () => {
  it("records the rounds in which a player was paired down", () => {
    const players = roster(4);
    const history: HistoryRound[] = [
      {
        round_number: 1,
        pairings: [
          { white_player_id: "p0001", black_player_id: "p0003", is_bye: false, result_code: "1-0" },
          { white_player_id: "p0002", black_player_id: "p0004", is_bye: false, result_code: "1-0" },
        ],
      },
      {
        round_number: 2,
        // p0001 (1 point) is paired down against p0003 (0 points): a downfloat.
        pairings: [
          { white_player_id: "p0001", black_player_id: "p0004", is_bye: false, result_code: "1-0" },
          { white_player_id: "p0002", black_player_id: "p0003", is_bye: false, result_code: "1-0" },
        ],
      },
    ];
    const candidates = buildPairingCandidates(players, history);
    const byId = new Map(candidates.map((c) => [c.player_id, c] as const));
    expect(byId.get("p0001")!.float_history).toEqual([2]);
    expect(byId.get("p0002")!.float_history).toEqual([2]);
    expect(byId.get("p0003")!.float_history).toEqual([]);
  });

  it("feeds float history into the engine player", () => {
    const player = toEnginePlayer(
      {
        player_id: "a",
        name: "A",
        rating: 1800,
        seed: 1,
        score: 2,
        opponents: [],
        colors: [],
        has_received_bye: false,
        float_history: [2, 4],
      },
      0,
    );
    expect(player.floatHistory).toEqual([2, 4]);
    expect(player.isMovedDown).toBe(true);
  });
});

describe("last-round criterion C3", () => {
  const withHistory = (id: string, colors: Array<"W" | "B">, score: number): PairingCandidate => ({
    player_id: id,
    name: id.toUpperCase(),
    rating: 1800,
    seed: Number(id.slice(1)),
    score,
    opponents: [],
    colors,
    has_received_bye: false,
  });

  it("excludes same-absolute-preference boards in every round (ADR-0024)", () => {
    // Both players have an absolute White preference and neither is a
    // topscorer, so the absolute colour criterion forbids the board in any
    // round. Before ADR-0024 the exclusion only fired when total_rounds
    // identified the final round.
    const s1 = [toEnginePlayer(withHistory("p1", ["B", "B"], 0), 0)];
    const s2 = [toEnginePlayer(withHistory("p2", ["B", "B"], 0), 1)];
    const previous = new Set<string>();

    const withoutTotalRounds = tryBracketConfiguration(s1, s2, previous, 3, "t");
    expect(withoutTotalRounds.pairedCount).toBe(0);
    expect(withoutTotalRounds.unpaired).toHaveLength(2);

    const withC3 = tryBracketConfiguration(s1, s2, previous, 3, "t", 3);
    expect(withC3.pairedCount).toBe(0);
    expect(withC3.unpaired).toHaveLength(2);
  });
});

describe("C.11 three identical colours", () => {
  it("flips a board rather than give a third consecutive colour", () => {
    const white = toEnginePlayer(
      {
        player_id: "a",
        name: "A",
        rating: 2000,
        seed: 1,
        score: 1,
        opponents: [],
        colors: ["W", "W"],
        has_received_bye: false,
      },
      0,
    );
    const black = toEnginePlayer(
      {
        player_id: "b",
        name: "B",
        rating: 1900,
        seed: 2,
        score: 1,
        opponents: [],
        colors: ["B", "W"],
        has_received_bye: false,
      },
      1,
    );
    const { pairings, relaxedColorConstraints } = createDutchSwissPairings([white, black], 3);
    expect(pairings[0][0].id).toBe("b");
    expect(relaxedColorConstraints).toBe(0);
  });

  it("relaxes and counts the board when both orientations violate C.11", () => {
    // Both players have had White twice: whoever takes White gets a third.
    const a = toEnginePlayer(
      {
        player_id: "a",
        name: "A",
        rating: 2000,
        seed: 1,
        score: 1,
        opponents: [],
        colors: ["W", "W"],
        has_received_bye: false,
      },
      0,
    );
    const b = toEnginePlayer(
      {
        player_id: "b",
        name: "B",
        rating: 1900,
        seed: 2,
        score: 1,
        opponents: [],
        colors: ["W", "W"],
        has_received_bye: false,
      },
      1,
    );
    const { relaxedColorConstraints } = createDutchSwissPairings([a, b], 3);
    expect(relaxedColorConstraints).toBe(1);
  });
});

describe("production validator", () => {
  const eligible = new Set(["a", "b", "c", "d"]);

  it("rejects an incomplete proposal", () => {
    const errors = validatePairingSet(
      [{ board_number: 1, white_player_id: "a", black_player_id: "b", is_bye: false }],
      eligible,
      { requireFullCoverage: true },
    );
    expect(errors.join(" ")).toContain("missing from this round");
  });

  it("rejects a duplicated player", () => {
    const errors = validatePairingSet(
      [
        { board_number: 1, white_player_id: "a", black_player_id: "b", is_bye: false },
        { board_number: 2, white_player_id: "a", black_player_id: "c", is_bye: false },
      ],
      eligible,
    );
    expect(errors.join(" ")).toContain("more than one board");
  });

  it("rejects a bye assigned to a player who is not eligible", () => {
    const errors = validatePairingSet(
      [{ board_number: 1, white_player_id: "z", black_player_id: null, is_bye: true }],
      eligible,
    );
    expect(errors.join(" ")).toContain("bye is assigned to a player who is not enrolled");
  });

  it("rejects multiple byes", () => {
    const errors = validatePairingSet(
      [
        { board_number: 1, white_player_id: "a", black_player_id: null, is_bye: true },
        { board_number: 2, white_player_id: "b", black_player_id: null, is_bye: true },
      ],
      eligible,
    );
    expect(errors.join(" ")).toContain("Only one bye");
  });

  it("rejects a bye in an even field and a missing bye in an odd field", () => {
    const even = validatePairingSet(
      [
        { board_number: 1, white_player_id: "a", black_player_id: "b", is_bye: false },
        { board_number: 2, white_player_id: "c", black_player_id: null, is_bye: true },
        { board_number: 3, white_player_id: "d", black_player_id: null, is_bye: true },
      ],
      eligible,
      { requireFullCoverage: true },
    );
    expect(even.join(" ")).toContain("cannot have a bye");

    const odd = validatePairingSet(
      [{ board_number: 1, white_player_id: "a", black_player_id: "b", is_bye: false }],
      new Set(["a", "b", "c"]),
      { requireFullCoverage: true },
    );
    expect(odd.join(" ")).toContain("requires exactly one bye");
  });

  it("accepts a complete, well-formed round", () => {
    expect(
      validatePairingSet(
        [
          { board_number: 1, white_player_id: "a", black_player_id: "b", is_bye: false },
          { board_number: 2, white_player_id: "c", black_player_id: "d", is_bye: false },
        ],
        eligible,
        { requireFullCoverage: true },
      ),
    ).toEqual([]);
  });
});
