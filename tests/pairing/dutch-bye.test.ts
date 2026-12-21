import { describe, expect, it } from "vitest";
import { DutchSwissProvider } from "@/lib/pairing/dutch-swiss-provider";
import { selectByePlayer } from "@/lib/pairing/dutch/bye";
import { toEnginePlayer } from "@/lib/pairing/dutch/types";
import type { PairingCandidate } from "@/lib/pairing/types";

function field(n: number): PairingCandidate[] {
  return Array.from({ length: n }, (_, i) => ({
    player_id: `p${i + 1}`,
    name: `P${i + 1}`,
    rating: 2000 - i * 10,
    seed: i + 1,
    score: 0,
    opponents: [],
    colors: [],
    has_received_bye: false,
    is_active: true,
  })) as PairingCandidate[];
}

function run(candidates: PairingCandidate[], round = 1) {
  return DutchSwissProvider.generate({
    tournament_id: "t",
    round_number: round,
    candidates,
    allow_repeat_opponents: false,
    total_rounds: 9,
  });
}

function covered(p: ReturnType<typeof run>) {
  return p.pairings.flatMap((x) => [x.white_player_id, x.black_player_id]).filter(Boolean);
}

describe("pairing-allocated bye", () => {
  it.each([
    [9, 4, true],
    [11, 5, true],
    [10, 5, false],
    [8, 4, false],
  ])("%i players → %i boards, bye=%s, nobody omitted", (n, boards, bye) => {
    const p = run(field(n));
    expect(p.pairings.filter((x) => !x.is_bye)).toHaveLength(boards);
    expect(p.pairings.filter((x) => x.is_bye)).toHaveLength(bye ? 1 : 0);
    expect(new Set(covered(p)).size).toBe(n);
    const byeRow = p.pairings.find((x) => x.is_bye);
    if (byeRow) expect(byeRow.black_player_id).toBeNull();
  });

  it("never gives a second bye while an eligible player exists", () => {
    const c = field(9);
    c[8].has_received_bye = true;
    const p = run(c, 2);
    expect(p.bye_player_id).not.toBe("p9");
    expect(p.pairings.filter((x) => !x.is_bye)).toHaveLength(4);
  });

  it("repeated odd rounds give each round one bye to a different player", () => {
    const c = field(7);
    const byes: string[] = [];
    for (let round = 1; round <= 5; round++) {
      const p = run(c, round);
      expect(p.pairings.filter((x) => x.is_bye)).toHaveLength(1);
      expect(new Set(covered(p)).size).toBe(7);
      byes.push(p.bye_player_id!);
      for (const x of p.pairings) {
        const w = c.find((q) => q.player_id === x.white_player_id)!;
        if (x.is_bye) {
          w.has_received_bye = true;
          w.score += 1;
          continue;
        }
        const b = c.find((q) => q.player_id === x.black_player_id)!;
        w.opponents = [...w.opponents, b.player_id];
        b.opponents = [...b.opponents, w.player_id];
        w.colors = [...w.colors, "W"];
        b.colors = [...b.colors, "B"];
        w.score += 1;
      }
    }
    expect(new Set(byes).size).toBe(5);
  });

  it("follows score groups rather than lowest rating alone", () => {
    const c = field(5);
    c[0].score = 0; // highest rated but lowest score
    for (const x of c.slice(1)) x.score = 1;
    expect(run(c, 2).bye_player_id).toBe("p1");
  });

  it("skips a bye candidate whose removal forces a rematch", () => {
    // p3 is the natural candidate, but without p3 the rest cannot pair:
    // p1 has already played p2 and p4 is gone? Build: p1,p2,p3 where p1-p2 met.
    const c = field(3).map((x) => toEnginePlayer(x, 0));
    c[0].opponents.add("p2");
    c[1].opponents.add("p1");
    c[0].score = 1;
    c[1].score = 1;
    // Lowest score is p3, but removing p3 leaves p1 vs p2 (rematch).
    expect(selectByePlayer(c)!.id).not.toBe("p3");
  });
});
