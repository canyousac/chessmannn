import { describe, expect, it } from "vitest";
import {
  evaluatePlayoffRequirement,
  type RankedStandingsRow,
} from "@/services/playoffs/playoff-requirement";

/**
 * Phase 14.3 (ADR-0020) — Automatic Playoff Requirement Evaluation.
 * The service must only read the ranking metadata produced by the Standings
 * Engine; these fixtures therefore express the RESOLVED standings.
 */

function row(
  rank: number,
  name: string,
  score: number,
  rank_group: number,
  is_rank_resolved: boolean,
): RankedStandingsRow {
  return { rank, player_id: `p-${name}`, name, score, rank_group, is_rank_resolved };
}

const COMPLETED = { status: "finished" };

describe("champion purpose", () => {
  it("requires no playoff when rank 1 is uniquely determined", () => {
    const standings = [row(1, "Meera", 2.5, 0, true), row(2, "Anju", 2.5, 1, true)];
    const e = evaluatePlayoffRequirement({
      tournament: COMPLETED,
      standings,
      config: { purpose: "champion" },
    });
    expect(e.evaluated).toBe(true);
    expect(e.required).toBe(false);
    expect(e.qualifiedPlayers).toEqual([]);
    expect(e.reason).toContain("Meera");
  });

  it("requires a playoff when rank 1 stays unresolved", () => {
    const standings = [row(1, "Meera", 2.5, 0, false), row(1, "Anju", 2.5, 0, false)];
    const e = evaluatePlayoffRequirement({
      tournament: COMPLETED,
      standings,
      config: { purpose: "champion" },
    });
    expect(e.required).toBe(true);
    expect(e.qualifiedPlayers).toEqual(["p-Meera", "p-Anju"]);
    expect(e.unresolved_ranks).toEqual([1]);
  });

  it("does not evaluate while the tournament is running", () => {
    const standings = [row(1, "Meera", 2.5, 0, false), row(1, "Anju", 2.5, 0, false)];
    const e = evaluatePlayoffRequirement({
      tournament: { status: "running" },
      standings,
      config: { purpose: "champion" },
    });
    expect(e.evaluated).toBe(false);
    expect(e.required).toBe(false);
  });
});

describe("qualifier purpose", () => {
  const resolved = [
    row(1, "A", 4, 0, true),
    row(2, "B", 3, 1, true),
    row(3, "C", 3, 2, true),
    row(4, "D", 2, 3, true),
    row(5, "E", 2, 4, true),
  ];

  it("requires no playoff when the cutoff is unique", () => {
    const e = evaluatePlayoffRequirement({
      tournament: COMPLETED,
      standings: resolved,
      config: { purpose: "qualifier", qualification_size: 4 },
    });
    expect(e.required).toBe(false);
  });

  it("requires a playoff when the cutoff group straddles the cut", () => {
    const contested = [
      row(1, "A", 4, 0, true),
      row(2, "B", 3, 1, true),
      row(3, "C", 3, 2, true),
      row(4, "D", 2, 3, false),
      row(4, "E", 2, 3, false),
    ];
    const e = evaluatePlayoffRequirement({
      tournament: COMPLETED,
      standings: contested,
      config: { purpose: "qualifier", qualification_size: 4 },
    });
    expect(e.required).toBe(true);
    expect(e.qualifiedPlayers).toEqual(["p-D", "p-E"]);
  });
});

describe("placement purpose", () => {
  it("requires no playoff when configured placements are unique", () => {
    const standings = [
      row(1, "A", 4, 0, true),
      row(2, "B", 3, 1, true),
      row(3, "C", 2, 2, true),
      row(4, "D", 1, 3, true),
    ];
    const e = evaluatePlayoffRequirement({
      tournament: COMPLETED,
      standings,
      config: { purpose: "placement", placements: [1, 2, 3] },
    });
    expect(e.required).toBe(false);
  });

  it("requires a playoff when a configured placement is unresolved", () => {
    const standings = [
      row(1, "A", 4, 0, true),
      row(2, "B", 3, 1, false),
      row(2, "C", 3, 1, false),
      row(4, "D", 1, 2, true),
    ];
    const e = evaluatePlayoffRequirement({
      tournament: COMPLETED,
      standings,
      config: { purpose: "placement", placements: [1, 2, 3] },
    });
    expect(e.required).toBe(true);
    expect(e.qualifiedPlayers).toEqual(["p-B", "p-C"]);
    expect(e.unresolved_ranks).toEqual([2]);
  });
});

describe("determinism and capacity", () => {
  it("is deterministic for a fixed clock", () => {
    const standings = [row(1, "A", 3, 0, false), row(1, "B", 3, 0, false)];
    const now = new Date("2026-07-30T10:00:00.000Z");
    const a = evaluatePlayoffRequirement(
      { tournament: COMPLETED, standings, config: { purpose: "champion" } },
      now,
    );
    const b = evaluatePlayoffRequirement(
      { tournament: COMPLETED, standings, config: { purpose: "champion" } },
      now,
    );
    expect(a).toEqual(b);
  });

  it("requires configuration review when the field exceeds the provider capacity", () => {
    const standings = Array.from({ length: 9 }, (_, i) => row(1, `P${i}`, 3, 0, false));
    const e = evaluatePlayoffRequirement({
      tournament: COMPLETED,
      standings,
      config: { purpose: "champion" },
    });
    expect(e.required).toBe(true);
    expect(e.configurationValid).toBe(false);
    expect(e.status).toBe("CONFIGURATION_REVIEW_REQUIRED");
    expect(e.configuration.maxPlayers).toBe(8);
    expect(e.configuration.reason).toContain("Single Elimination");
  });

  it("is READY when the configured provider can host the qualified field", () => {
    const standings = [row(1, "A", 3, 0, false), row(1, "B", 3, 0, false), row(3, "C", 2, 1, true)];
    const e = evaluatePlayoffRequirement({
      tournament: COMPLETED,
      standings,
      config: { purpose: "champion" },
    });
    expect(e.status).toBe("READY");
    expect(e.configurationValid).toBe(true);
  });

  it("requires review when the configured provider has no draw engine", () => {
    const standings = [row(1, "A", 3, 0, false), row(1, "B", 3, 0, false)];
    const e = evaluatePlayoffRequirement({
      tournament: COMPLETED,
      standings,
      config: { purpose: "champion", provider: "round_robin" },
    });
    expect(e.status).toBe("CONFIGURATION_REVIEW_REQUIRED");
    expect(e.configuration.recommendedAction).toBeTruthy();
  });
});
