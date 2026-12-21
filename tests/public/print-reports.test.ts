import { describe, expect, it } from "vitest";
import {
  buildAllReports,
  buildStandingsReport,
  PENDING_RESULT_LABEL,
  reportCellText,
} from "@/lib/reports/tournament-reports";
import type { PublicTournamentSnapshot } from "@/services/public/public.types";
import { snapshotFixture } from "./fixtures";

const base = snapshotFixture();
const build = (s: PublicTournamentSnapshot) => buildAllReports(s, s.standings);

describe("printable results", () => {
  it("keeps standings first and unchanged", () => {
    expect(build(base)[0]).toEqual(buildStandingsReport(base, base.standings));
  });

  it("titles the player list Players, not Club", () => {
    const players = build(base)[1];
    expect(players.id).toBe("player-list");
    expect(players.title).toBe("Players");
  });

  it("prints every round once, ascending, as one combined section", () => {
    const tables = build(base);
    const rounds = tables.filter((t) => t.id === "round-pairing-result");
    expect(rounds.map((t) => t.title)).toEqual([
      "Round 1 Pairing & Result",
      "Round 2 Pairing & Result",
      "Round 3 Pairing & Result",
    ]);
    expect(rounds[0].columns.map((c) => c.label)).toEqual(["Bd", "White", "Result", "Black"]);
  });

  it("never prints separate results or a cross table", () => {
    const ids = build(base).map((t) => t.id);
    expect(ids).not.toContain("results");
    expect(ids).not.toContain("pairings");
    expect(ids).not.toContain("cross-table");
    expect(build(base).some((t) => t.title === "Cross Table")).toBe(false);
  });

  it("does not assume five rounds: unpaired configured rounds still appear", () => {
    const s = { ...base, tournament: { ...base.tournament, num_rounds: 7 } };
    const rounds = build(s).filter((t) => t.id === "round-pairing-result");
    expect(rounds).toHaveLength(7);
    expect(rounds[6].title).toBe("Round 7 Pairing & Result");
    expect(rounds[6].rows).toHaveLength(0);
  });

  it("shows pending, bye and forfeit results correctly", () => {
    const r = base.rounds[0];
    const p0 = r.pairings[0];
    const s: PublicTournamentSnapshot = {
      ...base,
      rounds: [
        {
          ...r,
          pairings: [
            { ...p0, board_number: 1, result_code: null },
            { ...p0, board_number: 2, result_code: "forfeit_w" },
            { ...p0, board_number: 3, is_bye: true, result_code: "bye" },
          ],
        },
        ...base.rounds.slice(1),
      ],
    };
    const round1 = build(s).find((t) => t.title === "Round 1 Pairing & Result")!;
    expect(round1.rows.map((row) => reportCellText(row[2]))).toEqual([
      PENDING_RESULT_LABEL,
      "0 – 1 (F)",
      "1 – bye",
    ]);
    expect(reportCellText(round1.rows[2][3])).toBe("BYE");
  });
});
