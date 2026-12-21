// Phase 6 — time control configuration.
//
// The Board API proof must run on a Rapid clock (10+5). These tests pin that
// the organizer's choice is what reaches the official Lichess Arena parameters,
// that the old hard-coded 3+2 Blitz cannot come back, that Phase 3 idempotency
// and the offline tournament model are untouched, and that no new Lichess
// permission is requested for any of it.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  ARENA_TIME_CONTROL_PRESETS,
  DEFAULT_ARENA_TIME_CONTROL,
  LICHESS_ORGANIZER_SCOPES,
  arenaCreateInput,
  buildArenaCreateBody,
  buildSwissCreateBody,
  describeTimeControl,
  describeTimeControlProblem,
  isBoardApiTimeControl,
  lichessSpeedOf,
  readStoredTimeControl,
  swissClockFrom,
  timeControlFromPresetId,
  timeControlPresetId,
} from "@/lib/lichess/provisioning";
import { LICHESS_BOARD_SCOPES } from "@/lib/online/board";

const provisioningFns = readFileSync("src/services/online/onlineProvisioning.functions.ts", "utf8");
const provisioningLib = readFileSync("src/lib/lichess/provisioning.ts", "utf8");
const card = readFileSync("src/components/online/LichessProvisioningCard.tsx", "utf8");

const TEN_PLUS_FIVE = { clockTime: 10, clockIncrement: 5 };

describe("Phase 6 — 10+5 reaches the official Arena parameters", () => {
  it("translates 10+5 into clockTime minutes and clockIncrement seconds", () => {
    const body = buildArenaCreateBody(arenaCreateInput("Rapid Proof", TEN_PLUS_FIVE));
    expect(body["clockTime"]).toBe("10");
    expect(body["clockIncrement"]).toBe("5");
    expect(body["variant"]).toBe("standard");
    expect(body["rated"]).toBe("false");
  });

  it("classifies 10+5 as Rapid and labels it for the organizer", () => {
    expect(lichessSpeedOf(TEN_PLUS_FIVE)).toBe("Rapid");
    expect(describeTimeControl(TEN_PLUS_FIVE)).toBe("10+5 Rapid");
    expect(isBoardApiTimeControl(TEN_PLUS_FIVE)).toBe(true);
  });

  it("defaults an online tournament to the Phase 6 POC clock", () => {
    expect(DEFAULT_ARENA_TIME_CONTROL).toEqual(TEN_PLUS_FIVE);
    expect(readStoredTimeControl(null)).toEqual(TEN_PLUS_FIVE);
    expect(readStoredTimeControl({})).toEqual(TEN_PLUS_FIVE);
  });

  it("round-trips the stored choice", () => {
    expect(readStoredTimeControl({ time_control: { clockTime: 15, clockIncrement: 10 } })).toEqual({
      clockTime: 15,
      clockIncrement: 10,
    });
    expect(timeControlPresetId(TEN_PLUS_FIVE)).toBe("10+5");
    expect(timeControlFromPresetId("10+5")).toEqual(TEN_PLUS_FIVE);
    expect(timeControlFromPresetId("3+2")).toBeNull();
  });

  it("converts the same choice to Swiss seconds instead of a second constant", () => {
    expect(swissClockFrom(TEN_PLUS_FIVE)).toEqual({ clockLimit: 600, clockIncrement: 5 });
    const body = buildSwissCreateBody({
      name: "Rapid Proof",
      ...swissClockFrom(TEN_PLUS_FIVE),
      nbRounds: 5,
      rated: false,
    });
    expect(body["clock.limit"]).toBe("600");
    expect(body["clock.increment"]).toBe("5");
  });
});

describe("Phase 6 — official Lichess speed classification of every preset", () => {
  it("classifies each preset exactly as the Lichess FAQ does", () => {
    const expected: Record<string, [string, boolean]> = {
      "10+5": ["Rapid", true],
      "15+10": ["Rapid", true],
      "25+0": ["Classical", true],
      "30+20": ["Classical", true],
    };
    expect(ARENA_TIME_CONTROL_PRESETS.map((p) => p.id).sort()).toEqual(
      Object.keys(expected).sort(),
    );
    for (const preset of ARENA_TIME_CONTROL_PRESETS) {
      const [speed, boardApi] = expected[preset.id]!;
      expect(lichessSpeedOf(preset), preset.id).toBe(speed);
      expect(isBoardApiTimeControl(preset), preset.id).toBe(boardApi);
    }
  });

  it("makes 10+5 Rapid the selected Phase 6 POC default", () => {
    expect(DEFAULT_ARENA_TIME_CONTROL).toEqual(TEN_PLUS_FIVE);
    expect(describeTimeControl(DEFAULT_ARENA_TIME_CONTROL)).toBe("10+5 Rapid");
    expect(ARENA_TIME_CONTROL_PRESETS[0]!.id).toBe("10+5");
  });

  it("offers no Blitz preset at all and keeps 3+2 unreachable", () => {
    // Phase 6 conformance fix: 10+0 was removed because it is Blitz, so its
    // games cannot be played through the Board API.
    const blitz = ARENA_TIME_CONTROL_PRESETS.filter((p) => lichessSpeedOf(p) === "Blitz");
    expect(blitz.map((p) => p.id)).toEqual([]);
    expect(ARENA_TIME_CONTROL_PRESETS.every((p) => isBoardApiTimeControl(p))).toBe(true);
    expect(
      ARENA_TIME_CONTROL_PRESETS.some((p) => p.clockTime === 3 && p.clockIncrement === 2),
    ).toBe(false);
  });

  it("does not offer 10+0 and never presents it as Board API compatible", () => {
    expect(ARENA_TIME_CONTROL_PRESETS.some((p) => p.id === "10+0")).toBe(false);
    expect(timeControlFromPresetId("10+0")).toBeNull();
    expect(provisioningFns).toContain("not Board API compatible");
    expect(isBoardApiTimeControl({ clockTime: 10, clockIncrement: 0 })).toBe(false);
    expect(lichessSpeedOf({ clockTime: 10, clockIncrement: 0 })).toBe("Blitz");
  });
});

describe("Phase 6 — a stored clock is never silently rewritten", () => {
  it("returns an unsupported stored value unchanged instead of substituting the default", () => {
    // The old behaviour replaced a non-playable clock with 10+5, which made
    // ChessManager's record disagree with the tournament on Lichess.
    expect(readStoredTimeControl({ time_control: { clockTime: 10, clockIncrement: 0 } })).toEqual({
      clockTime: 10,
      clockIncrement: 0,
    });
    expect(readStoredTimeControl({ time_control: { clockTime: 3, clockIncrement: 2 } })).toEqual({
      clockTime: 3,
      clockIncrement: 2,
    });
    expect(provisioningLib).toContain("returned unchanged instead of being silently rewritten");
  });

  it("still falls back to the default only for a missing or malformed value", () => {
    expect(readStoredTimeControl(null)).toEqual(TEN_PLUS_FIVE);
    expect(readStoredTimeControl({ time_control: { clockTime: "x" } })).toEqual(TEN_PLUS_FIVE);
    expect(readStoredTimeControl({ time_control: { clockTime: 0, clockIncrement: 0 } })).toEqual(
      TEN_PLUS_FIVE,
    );
  });

  it("rejects an unsupported clock at selection", () => {
    expect(timeControlFromPresetId("3+2")).toBeNull();
    expect(timeControlFromPresetId("10+0")).toBeNull();
    expect(provisioningFns).toContain("That time control is not available.");
  });

  it("rejects an unsupported stored clock at creation instead of sending it", () => {
    expect(describeTimeControlProblem(TEN_PLUS_FIVE)).toBeNull();
    expect(describeTimeControlProblem({ clockTime: 3, clockIncrement: 2 })).toContain(
      "does not allow",
    );
    expect(provisioningFns).toContain("describeTimeControlProblem(timeControl)");
    const create = provisioningFns.slice(provisioningFns.indexOf("readStoredTimeControl(existing"));
    expect(create.indexOf("describeTimeControlProblem(timeControl)")).toBeLessThan(
      create.indexOf("createArenaTournament(token"),
    );
  });
});

describe("Phase 6 — 3+2 Blitz cannot be substituted", () => {
  it("keeps no hard-coded clock in the provisioning layer", () => {
    expect(provisioningLib).not.toMatch(/clockTime: 3[,}]/);
    expect(provisioningLib).not.toMatch(/ARENA_DEFAULTS/);
    // Arena shape defaults carry duration and rated only — never a clock.
    expect(provisioningLib).toContain("ARENA_SHAPE_DEFAULTS = { minutes: 60, rated: false }");
    expect(provisioningFns).not.toContain("clockLimit: 180");
    expect(provisioningFns).not.toContain("clockIncrement: 2");
  });

  it("passes the resolved control, not a literal, to the provider call", () => {
    expect(provisioningFns).toContain("readStoredTimeControl(existing?.metadata)");
    expect(provisioningFns).toContain("arenaCreateInput(tournament.name, timeControl)");
    expect(provisioningFns).toContain("swissClockFrom(timeControl)");
  });
});

describe("Phase 6 — Phase 3 idempotency and safety are intact", () => {
  it("still reuses a linked integration and claims atomically", () => {
    expect(provisioningFns).toContain('decision.action === "reuse"');
    expect(provisioningFns).toContain('decision.action === "in_progress"');
    expect(provisioningFns).toContain('.eq("status", existing!.status)');
    expect(provisioningFns).toContain('.neq("status", "detached")');
  });

  it("refuses to rewrite the clock once Lichess holds the tournament", () => {
    expect(provisioningFns).toContain(
      'existing.status === "linked" || existing.status === "linking"',
    );
  });

  it("never recreates or replaces an external tournament when the clock changes", () => {
    const setter = provisioningFns.slice(provisioningFns.indexOf("setOnlineTimeControl"));
    expect(setter).not.toContain("createArenaTournament");
    expect(setter).not.toContain("createSwissTournament");
    expect(setter).not.toContain("decryptStoredToken");
  });

  it("preserves the chosen clock on the linked record", () => {
    expect(provisioningFns).toContain("time_control: { ...timeControl }");
  });
});

describe("Phase 6 — offline tournaments and permissions unchanged", () => {
  it("refuses time-control configuration for an offline tournament", () => {
    const setter = provisioningFns.slice(provisioningFns.indexOf("setOnlineTimeControl"));
    expect(setter).toContain('tournament.mode !== "online"');
    expect(setter).toContain("PROVISIONING_MESSAGES.offline");
  });

  it("requests no new Lichess permission for the clock change", () => {
    expect(LICHESS_ORGANIZER_SCOPES).toEqual(["tournament:write"]);
    expect(LICHESS_BOARD_SCOPES).toEqual(["board:play"]);
    const setter = provisioningFns.slice(provisioningFns.indexOf("setOnlineTimeControl"));
    expect(setter).not.toMatch(/scope/i);
  });
});

describe("Phase 6 — the organizer sees the clock before creating", () => {
  it("shows the labelled time control in the provisioning card", () => {
    expect(card).toContain("Time control");
    expect(card).toContain("view.timeControl.label");
    expect(card).toContain("setOnlineTimeControl");
    expect(card).toContain("view.canEditTimeControl");
  });

  it("locks the selector once creation has started", () => {
    expect(provisioningFns).toContain(
      'canEditTimeControl: status !== "linked" && status !== "linking"',
    );
  });
});
