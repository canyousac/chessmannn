import { describe, expect, it } from "vitest";
import {
  toEnginePlayer,
  buildPreviousMatches,
  sortByScoreThenPairingNumber,
} from "@/lib/pairing/dutch/types";
import {
  groupPlayersByScore,
  sortedScoresDescending,
  ensureBsnAssignments,
} from "@/lib/pairing/dutch/score-groups";
import {
  arePlayersCompatible,
  recordDownfloat,
  previousFloatCount,
} from "@/lib/pairing/dutch/history";
import {
  getColorPreference,
  hasAbsoluteColorPreference,
  assignColorsFide,
} from "@/lib/pairing/dutch/colors";
import { selectByePlayer, isByeEligible } from "@/lib/pairing/dutch/bye";
import { validatePairings } from "@/lib/pairing/dutch/validation";
import type { PairingCandidate } from "@/lib/pairing/types";

function candidate(over: Partial<PairingCandidate> & { player_id: string }): PairingCandidate {
  return {
    player_id: over.player_id,
    display_name: over.display_name ?? over.player_id.toUpperCase(),
    rating: over.rating ?? 1500,
    score: over.score ?? 0,
    opponents: over.opponents ?? [],
    colors: over.colors ?? [],
    has_received_bye: over.has_received_bye ?? false,
    float_history: over.float_history ?? [],
    is_active: over.is_active ?? true,
  } as PairingCandidate;
}

const p = (id: string, over: Partial<PairingCandidate> = {}, idx = 0) =>
  toEnginePlayer(candidate({ player_id: id, ...over }), idx);

describe("score groups", () => {
  it("groups by score and orders brackets high to low", () => {
    const players = [p("a", { score: 1 }, 0), p("b", { score: 2 }, 1), p("c", { score: 1 }, 2)];
    const groups = groupPlayersByScore(players);
    expect(sortedScoresDescending(groups)).toEqual([2, 1]);
    expect(groups.get(1)!.map((x) => x.id)).toEqual(["a", "c"]);
  });

  it("assigns pairing numbers by score then rating", () => {
    const players = sortByScoreThenPairingNumber([
      p("low", { score: 0, rating: 2000 }, 1),
      p("high", { score: 3, rating: 1200 }, 0),
    ]);
    ensureBsnAssignments(players);
    expect(players.map((x) => x.id)).toEqual(["high", "low"]);
    expect(players.map((x) => x.bsn)).toEqual([1, 2]);
  });
});

describe("opponent history", () => {
  it("rejects players who have already met", () => {
    const a = p("a", { opponents: ["b"] }, 0);
    const b = p("b", { opponents: ["a"] }, 1);
    const c = p("c", {}, 2);
    const previous = buildPreviousMatches([a, b, c]);
    expect(arePlayersCompatible(a, b, previous)).toBe(false);
    expect(arePlayersCompatible(a, c, previous)).toBe(true);
  });

  it("tracks downfloats", () => {
    const a = p("a", {}, 0);
    recordDownfloat(a, 3);
    expect(a.floatHistory).toContain(3);
    expect(previousFloatCount(a)).toBeGreaterThan(0);
  });
});

describe("colour balance", () => {
  it("derives an absolute preference after two same colours", () => {
    const a = p("a", { colors: ["W", "W"] }, 0);
    expect(hasAbsoluteColorPreference(a)).toBe(true);
    expect(getColorPreference(a)).toBe("Black");
  });

  it("gives white to the player owed white", () => {
    const a = p("a", { colors: ["B", "B"] }, 0);
    const b = p("b", { colors: ["W", "B"] }, 1);
    const [white] = assignColorsFide(a, b);
    expect(white.id).toBe("a");
  });
});

describe("bye selection", () => {
  it("prefers the lowest scoring active player without a bye", () => {
    const players = [
      p("a", { score: 2 }, 0),
      p("b", { score: 0, has_received_bye: true }, 1),
      p("c", { score: 1 }, 2),
      p("d", { score: 0, is_active: false }, 3),
    ];
    expect(selectByePlayer(players)!.id).toBe("c");
    expect(isByeEligible(players[1])).toBe(false);
    expect(isByeEligible(players[3])).toBe(false);
  });
});

describe("validation", () => {
  it("flags duplicates, rematches and inactive players as errors", () => {
    const a = p("a", { opponents: ["b"] }, 0);
    const b = p("b", { opponents: ["a"] }, 1);
    const c = p("c", { is_active: false }, 2);
    const issues = validatePairings({
      players: [a, b, c],
      pairings: [
        [a, b],
        [a, c],
      ],
      byePlayer: null,
      boards: [1, 2],
    });
    const codes = issues.filter((i) => i.severity === "error").map((i) => i.code);
    expect(codes).toContain("duplicate_player");
    expect(codes).toContain("repeat_opponent");
    expect(codes).toContain("inactive_player");
  });

  it("treats a colour clash as a warning, not an error", () => {
    const a = p("a", { colors: ["W", "W"] }, 0);
    const b = p("b", { colors: ["W", "W"] }, 1);
    const issues = validatePairings({
      players: [a, b],
      pairings: [[a, b]],
      byePlayer: null,
      boards: [1],
    });
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(issues.some((i) => i.code === "color_conflict" && i.severity === "warning")).toBe(true);
  });
});
