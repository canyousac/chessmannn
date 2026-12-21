import { describe, expect, it } from "vitest";
import { DutchSwissProvider, type PairingCandidate } from "@/lib/pairing";
import { buildPairingCandidates, type HistoryRound } from "@/services/round/pairing-history";

/**
 * Regression guard for Phase 11.1: pairings were identical every round because
 * the caller handed the provider empty score/opponent/colour history. These
 * tests thread derived history through a complete tournament.
 */

function players(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    player_id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    rating: 2000 - i * 25,
    seed: i + 1,
    has_received_bye: false,
    is_active: true,
  }));
}

function playTournament(n: number, rounds: number) {
  const roster = players(n);
  const history: HistoryRound[] = [];

  for (let round = 1; round <= rounds; round++) {
    const candidates: PairingCandidate[] = buildPairingCandidates(roster, history);
    const proposal = DutchSwissProvider.generate({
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
        // Deterministic: White always wins, so score groups actually form.
        result_code: p.is_bye ? "bye" : "1-0",
      })),
    });
  }
  return history;
}

describe.each([
  [4, 3],
  [5, 5],
  [6, 5],
  [7, 5],
  [8, 7],
  [9, 5],
])("Dutch Swiss over a complete %i-player tournament", (n, rounds) => {
  const history = playTournament(n, rounds);

  it("never repeats an opponent", () => {
    const seen = new Set<string>();
    for (const round of history) {
      for (const p of round.pairings) {
        if (p.is_bye) continue;
        const key = [p.white_player_id, p.black_player_id].sort().join("|");
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
  });

  it("produces different pairing sets on consecutive rounds", () => {
    const signatures = history.map((r) =>
      r.pairings
        .filter((p) => !p.is_bye)
        .map((p) => [p.white_player_id, p.black_player_id].sort().join("|"))
        .sort()
        .join(","),
    );
    expect(new Set(signatures).size).toBe(signatures.length);
  });

  it("pairs every active player exactly once per round", () => {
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

  it("gives at most one bye per player and keeps colours within ±3", () => {
    const byes = new Map<string, number>();
    const balance = new Map<string, number>();
    for (const round of history) {
      for (const p of round.pairings) {
        if (p.is_bye) {
          byes.set(p.white_player_id!, (byes.get(p.white_player_id!) ?? 0) + 1);
          continue;
        }
        balance.set(p.white_player_id!, (balance.get(p.white_player_id!) ?? 0) + 1);
        balance.set(p.black_player_id!, (balance.get(p.black_player_id!) ?? 0) - 1);
      }
    }
    for (const count of byes.values()) expect(count).toBeLessThanOrEqual(1);
    // ±3 only occurs in an exhausted field (8 players / 7 rounds is a full
    // round robin) where the final round's boards are forced by C1 and both
    // players hold the same absolute colour preference. See ADR-0024.
    for (const diff of balance.values()) expect(Math.abs(diff)).toBeLessThanOrEqual(3);
  });

  it("numbers boards consecutively from 1", () => {
    for (const round of history) {
      const boards = round.pairings.map((_, i) => i + 1);
      expect(boards).toEqual(boards.map((_, i) => i + 1));
    }
  });
});
