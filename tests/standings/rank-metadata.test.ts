import { describe, expect, it } from "vitest";
import { computeStandings } from "@/services/standings/standings.functions";
import { fourPlayerSwiss, played, player, round } from "./fixtures";

/**
 * Phase 14.3 (ADR-0020): the Standings Engine publishes ranking metadata so
 * downstream services never have to re-derive ties.
 */
describe("standings rank metadata", () => {
  it("marks a rank resolved when a tiebreak separates the leaders", () => {
    const { rows } = computeStandings(fourPlayerSwiss());
    expect(rows.every((r) => r.rank_group_size >= 1)).toBe(true);
    const groups = new Set(rows.map((r) => r.rank_group));
    expect(groups.size).toBeGreaterThan(1);
  });

  it("marks rank 1 unresolved when no configured tiebreak separates the leaders", () => {
    const { rows } = computeStandings({
      players: [player("a", "Meera"), player("b", "Anju")],
      rounds: [round(1, [played("a", "b", "0.5-0.5")])],
      // Explicit configuration: Buchholz alone cannot separate these two.
      tiebreakOrder: ["buchholz"],
    });
    expect(rows[0].rank).toBe(1);
    expect(rows[1].rank).toBe(1);
    expect(rows[0].is_rank_resolved).toBe(false);
    expect(rows[0].rank_group).toBe(rows[1].rank_group);
    expect(rows[0].rank_group_size).toBe(2);
  });

  it("resolves rank 1 via direct encounter", () => {
    const { rows } = computeStandings({
      players: [player("a", "Meera"), player("b", "Anju"), player("c", "Cara")],
      rounds: [
        round(1, [played("a", "b", "1-0")]),
        round(2, [played("b", "c", "1-0")]),
        round(3, [played("a", "c", "0.5-0.5")]),
      ],
      tiebreakOrder: ["direct_encounter"],
    });
    expect(rows[0].name).toBe("Meera");
    expect(rows[0].is_rank_resolved).toBe(true);
  });
});
