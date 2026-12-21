import { describe, expect, it } from "vitest";
import {
  buildAllReports,
  buildCrossTableReport,
  buildPairingsReport,
  buildClubReport,
  buildRoundResultsReport,
  buildStandingsReport,
  formatScore,
  isPlayerCell,
  REPORT_LABELS,
} from "@/lib/reports/tournament-reports";
import { rawFixture, snapshotFixture } from "./fixtures";

const snapshot = snapshotFixture();
const round1 = snapshot.rounds[0];
const round2 = snapshot.rounds[1];

describe("report models", () => {
  it("formats scores like a wall chart", () => {
    expect(formatScore(2)).toBe("2");
    expect(formatScore(1.5)).toBe("1.5");
  });

  it("keeps every row aligned with its column set", () => {
    const tables = buildAllReports(snapshot, snapshot.standings, snapshot.crossTable);
    expect(tables.map((t) => t.id)).toEqual([
      "standings",
      "player-list",
      "round-pairing-result",
      "round-pairing-result",
      "round-pairing-result",
    ]);
    for (const table of tables) {
      expect(table.title.length).toBeGreaterThan(0);
      expect(REPORT_LABELS[table.id]).toBeDefined();
      for (const row of table.rows) expect(row).toHaveLength(table.columns.length);
    }
  });

  it("builds a standings report with combined tie-breaks and published round scores", () => {
    const table = buildStandingsReport(snapshot, snapshot.standings);
    expect(table.rows).toHaveLength(snapshot.standings.rows.length);
    expect(table.columns.length).toBe(7);
    expect(table.subtitle).toContain("Spring Open");
    expect(table.columns.map((column) => column.label)).toEqual([
      "#",
      "Player",
      "Pts.",
      "TB",
      "1",
      "2",
      "3",
    ]);
    expect(
      table.rows.find((row) => isPlayerCell(row[1]) && row[1].primary === "Alice")?.slice(4),
    ).toEqual(["", "", ""]);
    expect(
      table.rows.find((row) => isPlayerCell(row[1]) && row[1].primary === "=Carol")?.slice(4),
    ).toEqual(["", "BYE", ""]);
    expect(table.footnotes).toEqual([]);
  });

  it("awards gold, silver and bronze medals to the top three once finished", () => {
    const raw = rawFixture();
    raw.tournament = { ...raw.tournament, status: "finished" };
    const finished = snapshotFixture(raw);
    const table = buildStandingsReport(finished, finished.standings);
    expect(table.rows.map((row) => (isPlayerCell(row[1]) ? row[1].medal : undefined))).toEqual([
      "gold",
      "silver",
      "bronze",
      undefined,
    ]);
  });

  it("keeps medals off while the tournament is still running", () => {
    const table = buildStandingsReport(snapshot, snapshot.standings);
    for (const row of table.rows) {
      expect(isPlayerCell(row[1]) && row[1].medal).toBeFalsy();
    }
  });

  it("shows played win, loss, draw and bye without counting pending boards", () => {
    const raw = rawFixture();
    raw.rounds[0].pairings[0].results = [{ result_code: "1-0", white_score: 1 }];
    raw.rounds[0].pairings[1].results = [{ result_code: "0.5-0.5", white_score: 0.5 }];
    const played = snapshotFixture(raw);
    const report = buildStandingsReport(played, played.standings);
    const roundScores = new Map(
      report.rows.map((row) => [isPlayerCell(row[1]) ? row[1].primary : "", row.slice(4)]),
    );
    expect(roundScores.get("Alice")).toEqual(["1W", "", ""]);
    expect(roundScores.get("Dave")).toEqual(["0B", "Not paired", ""]);
    expect(roundScores.get("=Carol")).toEqual(["½B", "BYE", ""]);
  });

  it("builds a club from the enrolled players", () => {
    const table = buildClubReport(snapshot);
    expect(table.rows).toHaveLength(4);
  });

  it("prints byes and pending boards without inventing results", () => {
    const pairings = buildPairingsReport(snapshot, round2);
    expect(pairings.title).toBe("Round 2 Pairings");
    expect(pairings.rows[0][3]).toBe(""); // unplayed board has no result
    expect(pairings.rows[1][2]).toBe("BYE");
  });

  it("reports how many boards have been entered", () => {
    expect(buildRoundResultsReport(snapshot, round1).subtitle).toContain("2/2 reported");
    expect(buildRoundResultsReport(snapshot, round2).subtitle).toContain("1/2 reported");
  });

  it("builds a cross table with a legend and one column per round", () => {
    const table = buildCrossTableReport(snapshot, snapshot.crossTable);
    expect(table.columns.map((c) => c.key)).toEqual(["name", "rating", "r1", "r2", "total"]);
    expect(table.footnotes[0]).toMatch(/bye/i);
  });

  it("is pure — no React or DOM in the report module", async () => {
    const source = await import("node:fs/promises").then((fs) =>
      fs.readFile("src/lib/reports/tournament-reports.ts", "utf8"),
    );
    expect(source).not.toMatch(/from "react"|document\.|window\./);
  });
});
