// Phase 6 — Lichess Arena timing validation.
//
// The official Arena API (https://lichess-org.github.io/api/, api-tournament.yaml)
// enforces:
//
//   3 <= (minutes * 60) / (96 * clockTime + 48 * clockIncrement + 15) <= 150
//
// 10+5 over 60 minutes gives 2.96 and is rejected by Lichess; 70 minutes gives
// 3.46 and passes, so 70 is the Phase 6 POC duration.

import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ARENA_DURATION_RATIO_MAX,
  ARENA_DURATION_RATIO_MIN,
  ARENA_TIME_CONTROL_PRESETS,
  arenaCreateInput,
  arenaDurationRatio,
  arenaMinutesFor,
  buildArenaCreateBody,
  describeArenaDurationProblem,
  isValidArenaDuration,
  maxArenaMinutes,
  minArenaMinutes,
} from "@/lib/lichess/provisioning";

const TEN_PLUS_FIVE = { clockTime: 10, clockIncrement: 5 };
const tournamentServer = readFileSync("src/services/lichess/lichessTournament.server.ts", "utf8");

describe("Phase 6 — the documented Lichess timing ratio", () => {
  it("uses the official bounds", () => {
    expect(ARENA_DURATION_RATIO_MIN).toBe(3);
    expect(ARENA_DURATION_RATIO_MAX).toBe(150);
  });

  it("reproduces the 10+5 numbers from the Lichess formula", () => {
    expect(arenaDurationRatio(TEN_PLUS_FIVE, 60)).toBeCloseTo(2.96, 2);
    expect(arenaDurationRatio(TEN_PLUS_FIVE, 70)).toBeCloseTo(3.46, 2);
    expect(minArenaMinutes(TEN_PLUS_FIVE)).toBe(61);
    expect(maxArenaMinutes(TEN_PLUS_FIVE)).toBe(3037);
  });

  it("rejects 10+5 with 60 minutes and accepts 70 and 80", () => {
    expect(isValidArenaDuration(TEN_PLUS_FIVE, 60)).toBe(false);
    expect(isValidArenaDuration(TEN_PLUS_FIVE, 70)).toBe(true);
    expect(isValidArenaDuration(TEN_PLUS_FIVE, 80)).toBe(true);
  });

  it("explains an invalid duration instead of guessing", () => {
    expect(describeArenaDurationProblem(TEN_PLUS_FIVE, 60)).toContain("at least 61 minutes");
    expect(describeArenaDurationProblem(TEN_PLUS_FIVE, 70)).toBeNull();
    expect(describeArenaDurationProblem(TEN_PLUS_FIVE, 99_999)).toContain("at most");
    expect(describeArenaDurationProblem(TEN_PLUS_FIVE, 0)).toContain("positive");
  });
});

describe("Phase 6 — the POC tournament is configured for 10+5 over 70 minutes", () => {
  it("resolves the Arena duration to 70 minutes for 10+5", () => {
    expect(arenaMinutesFor(TEN_PLUS_FIVE)).toBe(70);
    const body = buildArenaCreateBody(arenaCreateInput("Rapid Proof", TEN_PLUS_FIVE));
    expect(body["clockTime"]).toBe("10");
    expect(body["clockIncrement"]).toBe("5");
    expect(body["minutes"]).toBe("70");
  });

  it("honours an explicit duration that already satisfies the constraint", () => {
    expect(arenaMinutesFor(TEN_PLUS_FIVE, 90)).toBe(90);
    expect(arenaCreateInput("Rapid Proof", TEN_PLUS_FIVE, 90).minutes).toBe(90);
  });

  it("produces a valid duration for every supported preset", () => {
    for (const preset of ARENA_TIME_CONTROL_PRESETS) {
      const minutes = arenaMinutesFor(preset);
      expect(
        isValidArenaDuration(preset, minutes),
        `${preset.id} resolved to ${minutes} minutes`,
      ).toBe(true);
      expect(describeArenaDurationProblem(preset, minutes)).toBeNull();
    }
  });
});

describe("Phase 6 — invalid settings never reach Lichess", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("validates locally before the provider call", () => {
    expect(tournamentServer).toContain("describeArenaDurationProblem(input, input.minutes)");
    expect(tournamentServer.indexOf("describeArenaDurationProblem(input")).toBeLessThan(
      tournamentServer.indexOf('postForm("/tournament"'),
    );
  });

  it("throws without issuing a request for 10+5 over 60 minutes", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { createArenaTournament } = await import("@/services/lichess/lichessTournament.server");

    await expect(
      createArenaTournament("token", {
        name: "Rapid Proof",
        ...TEN_PLUS_FIVE,
        minutes: 60,
        rated: false,
      }),
    ).rejects.toThrow(/at least 61 minutes/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
