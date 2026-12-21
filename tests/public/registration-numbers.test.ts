// Public registration numbers (public tournament identification).
//
// Player names are not unique, so every public player-facing surface carries
// the tournament-scoped registration number as a secondary label. These tests
// pin both halves of the contract: the number is present everywhere, and no
// other registration data (PII, payment, tokens, answers) leaks with it.

import { describe, expect, it } from "vitest";
import { buildPublicFacts } from "@/services/public/public.mappers";
import {
  buildCrossTableReport,
  buildPairingsReport,
  buildClubReport,
  buildRoundResultsReport,
  buildStandingsReport,
  isPlayerCell,
  registrationNumbersOf,
  reportCellText,
  type ReportCell,
} from "@/lib/reports/tournament-reports";
import { buildFinalResultsReport } from "@/lib/reports/final-results-reports";
import { deriveFinalResults } from "@/services/final-results/final-results.helpers";
import { exportCrossTable, exportPairings, exportPlayers } from "@/lib/export/tournament-export";
import { rawFixture, snapshotFixture } from "./fixtures";

const snapshot = snapshotFixture();

function cells(rows: readonly ReportCell[][]): ReportCell[] {
  return rows.flat();
}

describe("public registration numbers", () => {
  it("projects the server-provided number onto public players", () => {
    const facts = buildPublicFacts(rawFixture());
    expect(facts.players.map((p) => p.registration_number)).toEqual([
      "SO-0001",
      "SO-0002",
      "SO-0003",
      null, // no registration -> nothing invented
    ]);
  });

  it("projects the number onto both sides of every pairing", () => {
    const facts = buildPublicFacts(rawFixture());
    const board = facts.rounds[0].pairings[0];
    expect(board.white_registration_number).toBe("SO-0001");
    expect(board.black_registration_number).toBeNull();
  });

  it("includes the number in the club, standings and cross table", () => {
    for (const table of [
      buildClubReport(snapshot),
      buildStandingsReport(snapshot, snapshot.standings),
      buildCrossTableReport(snapshot, snapshot.crossTable),
    ]) {
      const players = cells(table.rows).filter(isPlayerCell);
      expect(players.length).toBeGreaterThan(0);
      expect(players.some((c) => c.secondary === "SO-0001")).toBe(true);
      // Alice's row reads "Alice" with "SO-0001" underneath, never merged.
      const alice = players.find((c) => c.primary === "Alice");
      expect(alice).toMatchObject({ primary: "Alice", secondary: "SO-0001" });
    }
  });

  it("includes the number in pairings and results, and leaves byes alone", () => {
    const pairings = buildPairingsReport(snapshot, snapshot.rounds[0]);
    const results = buildRoundResultsReport(snapshot, snapshot.rounds[0]);
    for (const table of [pairings, results]) {
      expect(
        cells(table.rows)
          .filter(isPlayerCell)
          .some((c) => c.secondary === "SO-0001"),
      ).toBe(true);
    }
    const bye = buildPairingsReport(snapshot, snapshot.rounds[1]).rows[1][2];
    expect(bye).toBe("BYE");
  });

  it("includes the number in final results", () => {
    const results = deriveFinalResults(snapshot.standings.rows, null, {
      tournament_status: "completed",
    });
    const table = buildFinalResultsReport(
      results,
      snapshot.tournament.name,
      registrationNumbersOf(snapshot),
    );
    const players = cells(table.rows).filter(isPlayerCell);
    expect(players.some((c) => c.secondary?.startsWith("SO-"))).toBe(true);
  });

  it("renders numbers as flat text in exports and never as a fabricated value", () => {
    expect(reportCellText({ primary: "Alice", secondary: "SO-0001" })).toBe("Alice (SO-0001)");
    expect(reportCellText({ primary: "Dave", secondary: null })).toBe("Dave");

    const players = exportPlayers(snapshot, "csv").content;
    expect(players).toContain("SO-0001");
    const daveRow = players.split("\r\n").find((l) => l.includes("Dave"))!;
    expect(daveRow).toContain(",,"); // empty number column, no placeholder
  });

  it("exposes the number without any other registration data", () => {
    const serialized = JSON.stringify(buildPublicFacts(rawFixture()));
    for (const leak of [
      "email",
      "phone",
      "dob",
      "payment",
      "amount",
      "answers",
      "public_token",
      "registration_id",
      "registration_status",
    ]) {
      expect(serialized).not.toContain(leak);
    }
    expect(serialized).toContain("SO-0001");

    for (const file of [
      exportPlayers(snapshot, "json"),
      exportPairings(snapshot, "json"),
      exportCrossTable(snapshot, snapshot.crossTable, "json"),
    ]) {
      expect(file.content).not.toMatch(/email|phone|dob|payment|public_token/i);
    }
  });
});
