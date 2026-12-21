/**
 * Tiebreak defaults: no explicit organizer selection means "all applicable
 * tiebreaks for the tournament format"; an explicit selection wins verbatim.
 */
import { describe, expect, it } from "vitest";

import { APPLICABLE_TIEBREAKS, resolveTiebreakOrder } from "@/lib/tournaments/tiebreaks";
import { computeStandings } from "@/services/standings/standings.functions";

describe("resolveTiebreakOrder", () => {
  it("uses all applicable tiebreaks when nothing is configured", () => {
    expect(resolveTiebreakOrder([], "dutch_swiss")).toEqual([...APPLICABLE_TIEBREAKS.dutch_swiss]);
    expect(resolveTiebreakOrder(null, "round_robin")).toEqual([
      ...APPLICABLE_TIEBREAKS.round_robin,
    ]);
    expect(resolveTiebreakOrder(undefined, undefined)).toEqual([
      ...APPLICABLE_TIEBREAKS.dutch_swiss,
    ]);
  });

  it("omits opponent-sum tiebreaks for round robin", () => {
    expect(resolveTiebreakOrder([], "round_robin")).not.toContain("buchholz");
  });

  it("keeps an explicit custom order exactly as configured", () => {
    expect(resolveTiebreakOrder(["wins", "buchholz"], "round_robin")).toEqual(["wins", "buchholz"]);
  });
});

describe("computeStandings tiebreak resolution", () => {
  const input = {
    players: [
      { id: "a", name: "A", rating: 0, is_active: true },
      { id: "b", name: "B", rating: 0, is_active: true },
    ],
    rounds: [
      {
        round_number: 1,
        is_scored: true,
        pairings: [
          {
            white_player_id: "a",
            black_player_id: "b",
            is_bye: false,
            result_code: "1-0",
          },
        ],
      },
    ],
  };

  it("applies all applicable tiebreaks when none are configured", () => {
    const res = computeStandings({ ...input, tiebreakOrder: [], pairingSystem: "dutch_swiss" });
    expect(res.tiebreakOrder).toEqual([...APPLICABLE_TIEBREAKS.dutch_swiss]);
  });

  it("respects an explicit configuration", () => {
    const res = computeStandings({
      ...input,
      tiebreakOrder: ["wins"],
      pairingSystem: "dutch_swiss",
    });
    expect(res.tiebreakOrder).toEqual(["wins"]);
  });
});
