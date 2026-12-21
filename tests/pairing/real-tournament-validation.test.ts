import { describe, expect, it } from "vitest";
import { auditSimulation, signature } from "../../scripts/pairing/validation/audit";
import { simulateTournament } from "../../scripts/pairing/validation/simulate";
import {
  STRESS_TIERS,
  VALIDATION_TOURNAMENTS,
  type ValidationTournament,
} from "../../scripts/pairing/validation/tournaments";

/**
 * Phase 16.1.1 — real-tournament validation regression suite.
 *
 * Locks in the absolute FIDE guarantees measured in
 * `docs/validation/PAIRING_VALIDATION_REPORT.md`: complete coverage, no
 * duplicates, no rematches, correct bye allocation, last-round C3, and
 * deterministic output — across small, medium, large and stress fields.
 *
 * The 500/1000-player tiers stay in the CLI suite
 * (`scripts/pairing/validation-suite.ts`) to keep the test run fast.
 */

const CORPUS: ValidationTournament[] = [
  ...VALIDATION_TOURNAMENTS.filter((t) => t.players.length <= 300),
  ...STRESS_TIERS.filter((t) => t.players.length <= 300),
];

describe.each(CORPUS.map((t) => [t.label, t] as const))("%s", (_label, tournament) => {
  const sim = simulateTournament(tournament.players, { totalRounds: tournament.totalRounds });
  const report = auditSimulation(tournament.label, sim);
  const of = (code: string) => report.findings.filter((f) => f.code === code);

  it("seats every active player exactly once, every round", () => {
    expect(of("coverage")).toEqual([]);
    expect(of("duplicate_player")).toEqual([]);
  });

  it("never repeats an opponent (C1)", () => {
    expect(of("rematch")).toEqual([]);
    for (const m of report.metrics) expect(m.forcedRepeats).toBe(0);
  });

  it("allocates exactly one bye on odd fields and none on even fields", () => {
    expect(of("bye_count")).toEqual([]);
    expect(of("bye_inactive")).toEqual([]);
  });

  it("is deterministic across identical runs", () => {
    const repeat = simulateTournament(tournament.players, {
      totalRounds: tournament.totalRounds,
    });
    expect(signature(repeat)).toBe(signature(sim));
  });

  /**
   * Known gap — see PAIRING_VALIDATION_REPORT.md §3.2. Exactly one board per
   * final round comes from the colour-blind terminal fallback and can pair two
   * non-topscorers with the same absolute colour preference. Enable once the
   * fix is approved.
   */
  it("satisfies the last-round absolute colour criterion (C3)", () => {
    const last = sim.rounds[sim.rounds.length - 1];
    const byId = new Map(last.candidates.map((c) => [c.player_id, c]));
    const absolute = (colors: Array<"W" | "B">) => {
      if (colors.length === 0) return null;
      const diff = colors.filter((c) => c === "W").length - colors.filter((c) => c === "B").length;
      if (Math.abs(diff) > 1) return diff > 0 ? "B" : "W";
      if (colors.length >= 2 && colors[colors.length - 1] === colors[colors.length - 2]) {
        return colors[colors.length - 1] === "W" ? "B" : "W";
      }
      return null;
    };
    const topscorer = (score: number) => score > (tournament.totalRounds - 1) * 0.5;

    for (const board of last.proposal.pairings) {
      if (board.is_bye) continue;
      const white = byId.get(board.white_player_id)!;
      const black = byId.get(board.black_player_id as string)!;
      if (topscorer(white.score) || topscorer(black.score)) continue;
      const wa = absolute(white.colors);
      const ba = absolute(black.colors);
      if (wa && ba) expect(wa).not.toBe(ba);
    }
  });

  it("keeps per-round pairing time within the interactive budget", () => {
    expect(report.slowestRoundMs).toBeLessThan(2000);
  });

  /**
   * Known gap — see PAIRING_VALIDATION_REPORT.md §3.1. The engine enforces the
   * same-absolute-colour-preference criterion only in the final round, so
   * mid-tournament boards can pair two players with the same absolute
   * preference. Enable once the fix is approved.
   */
  it("satisfies the absolute colour criterion in every round", () => {
    expect(report.findings.filter((f) => f.code === "absolute_colour_preference")).toEqual([]);
  });
});
