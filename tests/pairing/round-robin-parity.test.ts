import { describe, expect, it } from "vitest";
import { getPairingProvider, RoundRobinProvider, type PairingCandidate } from "@/lib/pairing";
import { roundRobinCycleLength } from "@/lib/pairing/round-robin/schedule";
import { buildPairingCandidates } from "@/services/round/pairing-history";

function makeCandidates(n: number): PairingCandidate[] {
  return Array.from({ length: n }, (_, i) => ({
    player_id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    rating: 2000 - i,
    seed: i + 1,
    score: 0,
    opponents: [],
    colors: [],
    has_received_bye: false,
    is_active: true,
  }));
}

function playFullTournament(n: number, rounds = roundRobinCycleLength(n)) {
  const base = makeCandidates(n);
  const history: Array<{
    round_number: number;
    pairings: Array<{
      white_player_id: string | null;
      black_player_id: string | null;
      is_bye: boolean;
      result_code: string | null;
    }>;
  }> = [];

  for (let round = 1; round <= rounds; round++) {
    const candidates = buildPairingCandidates(
      base.map((c) => ({
        player_id: c.player_id,
        name: c.name,
        rating: c.rating,
        seed: c.seed,
        has_received_bye: false,
        is_active: true,
      })),
      history,
    );
    const proposal = RoundRobinProvider.generate({
      tournament_id: "t",
      round_number: round,
      candidates,
      allow_repeat_opponents: false,
    });
    history.push({
      round_number: round,
      pairings: proposal.pairings.map((p) => ({
        white_player_id: p.white_player_id,
        black_player_id: p.black_player_id,
        is_bye: p.is_bye,
        result_code: p.is_bye ? "bye" : "1-0",
      })),
    });
  }
  return history;
}

describe("provider resolution", () => {
  it("resolves each pairing system to its own provider", () => {
    expect(getPairingProvider("dutch_swiss").id).toBe("dutch_swiss");
    expect(getPairingProvider("round_robin").id).toBe("round_robin");
    expect(getPairingProvider("manual").id).toBe("placeholder");
  });

  it("never falls back to the placeholder for round robin", () => {
    expect(getPairingProvider("round_robin")).toBe(RoundRobinProvider);
  });
});

describe.each([3, 4, 5, 6, 7, 8, 9, 11])("round robin with %i players", (n) => {
  const rounds = roundRobinCycleLength(n);
  const history = playFullTournament(n);

  it("runs the Berger cycle length", () => {
    expect(rounds).toBe(n % 2 === 0 ? n - 1 : n);
    expect(history).toHaveLength(rounds);
  });

  it("pairs every player against every other exactly once", () => {
    const met = new Map<string, number>();
    for (const round of history) {
      for (const p of round.pairings) {
        if (p.is_bye) continue;
        const key = [p.white_player_id, p.black_player_id].sort().join("|");
        met.set(key, (met.get(key) ?? 0) + 1);
      }
    }
    expect([...met.values()].every((v) => v === 1)).toBe(true);
    expect(met.size).toBe((n * (n - 1)) / 2);
  });

  it("gives every player exactly one game or bye per round", () => {
    for (const round of history) {
      const seen = new Set<string>();
      for (const p of round.pairings) {
        for (const id of [p.white_player_id, p.black_player_id]) {
          if (!id) continue;
          expect(seen.has(id)).toBe(false);
          seen.add(id);
        }
      }
      expect(seen.size).toBe(n);
    }
  });

  it("rotates byes so nobody sits out twice", () => {
    const byes = history.flatMap((r) =>
      r.pairings.filter((p) => p.is_bye).map((p) => p.white_player_id),
    );
    if (n % 2 === 0) {
      expect(byes).toHaveLength(0);
    } else {
      expect(byes).toHaveLength(rounds);
      expect(new Set(byes).size).toBe(n);
    }
  });

  it("keeps colours balanced within one game", () => {
    const balance = new Map<string, number>();
    for (const round of history) {
      for (const p of round.pairings) {
        if (p.is_bye) continue;
        balance.set(p.white_player_id!, (balance.get(p.white_player_id!) ?? 0) + 1);
        balance.set(p.black_player_id!, (balance.get(p.black_player_id!) ?? 0) - 1);
      }
    }
    for (const diff of balance.values()) expect(Math.abs(diff)).toBeLessThanOrEqual(1);
  });
});

describe("double round robin", () => {
  it("pairs every player twice with reversed colours", () => {
    const n = 6;
    const history = playFullTournament(n, roundRobinCycleLength(n) * 2);
    const met = new Map<string, string[]>();
    for (const round of history) {
      for (const p of round.pairings) {
        if (p.is_bye) continue;
        const key = [p.white_player_id, p.black_player_id].sort().join("|");
        met.set(key, [...(met.get(key) ?? []), p.white_player_id!]);
      }
    }
    expect(met.size).toBe((n * (n - 1)) / 2);
    for (const whites of met.values()) {
      expect(whites).toHaveLength(2);
      expect(new Set(whites).size).toBe(2);
    }
  });
});

describe("player-count guardrails", () => {
  it("rejects fields outside the FIDE Berger tables", () => {
    expect(() =>
      RoundRobinProvider.generate({
        tournament_id: "t",
        round_number: 1,
        candidates: makeCandidates(2),
        allow_repeat_opponents: false,
      }),
    ).toThrow(/3-16 players/);
    expect(() =>
      RoundRobinProvider.generate({
        tournament_id: "t",
        round_number: 1,
        candidates: makeCandidates(17),
        allow_repeat_opponents: false,
      }),
    ).toThrow(/3-16 players/);
  });
});
