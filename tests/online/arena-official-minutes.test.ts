// Phase 6 conformance — the official Arena `minutes` enum.
//
// The Arena endpoint (https://lichess-org.github.io/api/, api-tournament.yaml)
// constrains `minutes` to a fixed enum. Satisfying the duration ratio is not
// enough: a ratio-valid value outside the enum is rejected with a 400. Rounding
// up to the next ten minutes produced 130 for 25+0 and 200 for 30+20, neither
// of which Lichess accepts.
//
// The conversion happens only on the way to Lichess. The organizer's stored
// ChessManager time control is never rewritten.

import { describe, expect, it } from "vitest";

import {
  ARENA_OFFICIAL_MINUTES,
  ARENA_TIME_CONTROL_PRESETS,
  arenaCreateInput,
  arenaDurationRatio,
  arenaMinutesFor,
  buildArenaCreateBody,
  describeArenaDurationProblem,
  isOfficialArenaMinutes,
  isValidArenaDuration,
  maxArenaMinutes,
  minArenaMinutes,
  readStoredTimeControl,
  ARENA_DURATION_RATIO_MAX,
  ARENA_DURATION_RATIO_MIN,
} from "@/lib/lichess/provisioning";

describe("Phase 6 conformance — the official Arena minutes enum", () => {
  it("lists the documented values", () => {
    expect([...ARENA_OFFICIAL_MINUTES]).toEqual([
      20, 25, 30, 35, 40, 45, 50, 55, 60, 70, 80, 90, 100, 110, 120, 150, 180, 210, 240, 270, 300,
      330, 360, 420, 480, 540, 600, 720,
    ]);
    expect(isOfficialArenaMinutes(150)).toBe(true);
    expect(isOfficialArenaMinutes(130)).toBe(false);
    expect(isOfficialArenaMinutes(200)).toBe(false);
  });

  it("resolves every supported preset to an official enum value", () => {
    for (const preset of ARENA_TIME_CONTROL_PRESETS) {
      const minutes = arenaMinutesFor(preset);
      expect(isOfficialArenaMinutes(minutes), `${preset.id} → ${minutes}`).toBe(true);
    }
  });

  it("keeps every resolved duration inside the documented ratio bounds", () => {
    for (const preset of ARENA_TIME_CONTROL_PRESETS) {
      const minutes = arenaMinutesFor(preset);
      expect(minutes).toBeGreaterThanOrEqual(minArenaMinutes(preset));
      expect(minutes).toBeLessThanOrEqual(maxArenaMinutes(preset));
      expect(isValidArenaDuration(preset, minutes), preset.id).toBe(true);
      const ratio = arenaDurationRatio(preset, minutes);
      expect(ratio).toBeGreaterThanOrEqual(ARENA_DURATION_RATIO_MIN);
      expect(ratio).toBeLessThanOrEqual(ARENA_DURATION_RATIO_MAX);
      expect(describeArenaDurationProblem(preset, minutes), preset.id).toBeNull();
    }
  });

  it("fixes the two durations the audit flagged", () => {
    const twentyFive = { clockTime: 25, clockIncrement: 0 };
    const thirty = { clockTime: 30, clockIncrement: 20 };
    // Previously 130 (enum jumps 120 → 150) and 200 (enum jumps 180 → 210).
    expect(arenaMinutesFor(twentyFive)).toBe(150);
    expect(arenaMinutesFor(thirty)).toBe(210);
    expect(minArenaMinutes(twentyFive)).toBe(121);
    expect(minArenaMinutes(thirty)).toBe(193);
    expect(buildArenaCreateBody(arenaCreateInput("Classical", twentyFive))["minutes"]).toBe("150");
    expect(buildArenaCreateBody(arenaCreateInput("Classical", thirty))["minutes"]).toBe("210");
  });

  it("keeps the established Rapid durations", () => {
    expect(arenaMinutesFor({ clockTime: 10, clockIncrement: 5 })).toBe(70);
    expect(arenaMinutesFor({ clockTime: 15, clockIncrement: 10 })).toBe(100);
  });

  it("raises an explicit preference to the next official value", () => {
    const tc = { clockTime: 10, clockIncrement: 5 };
    expect(arenaMinutesFor(tc, 90)).toBe(90);
    expect(arenaMinutesFor(tc, 95)).toBe(100);
    expect(arenaMinutesFor(tc, 61)).toBe(70);
  });

  it("explains a non-enum duration instead of letting Lichess reject it", () => {
    const twentyFive = { clockTime: 25, clockIncrement: 0 };
    const problem = describeArenaDurationProblem(twentyFive, 130);
    expect(problem).toContain("130 minutes is not one of them");
    expect(problem).toContain("150");
    expect(describeArenaDurationProblem({ clockTime: 30, clockIncrement: 20 }, 200)).toContain(
      "210",
    );
  });

  it("does not rewrite the stored ChessManager time control", () => {
    const stored = { time_control: { clockTime: 25, clockIncrement: 0 } };
    expect(readStoredTimeControl(stored)).toEqual({ clockTime: 25, clockIncrement: 0 });
    // Only the Arena `minutes` value is derived; the clock passes through.
    const input = arenaCreateInput("Classical", readStoredTimeControl(stored));
    expect(input.clockTime).toBe(25);
    expect(input.clockIncrement).toBe(0);
    expect(input.minutes).toBe(150);
  });
});
