import { describe, expect, it } from "vitest";
import { buildPublicFacts } from "@/services/public/public.mappers";
import { buildAllReports } from "@/lib/reports/tournament-reports";
import { buildExport } from "@/lib/export/tournament-export";
import { largeRawFixture, snapshotFixture } from "./fixtures";

/**
 * Budgets are deliberately generous — they catch accidental O(n^2) work in the
 * public projection layer, not machine speed.
 */
describe("large tournament performance", () => {
  const raw = largeRawFixture(600, 9);

  it("projects 600 players x 9 rounds quickly", () => {
    const start = performance.now();
    const facts = buildPublicFacts(raw);
    const elapsed = performance.now() - start;

    expect(facts.players).toHaveLength(600);
    expect(facts.rounds).toHaveLength(9);
    expect(facts.rounds[0].pairings).toHaveLength(300);
    expect(elapsed).toBeLessThan(1000);
  });

  it("derives the full snapshot within budget", () => {
    const start = performance.now();
    const snapshot = snapshotFixture(raw);
    const elapsed = performance.now() - start;

    expect(snapshot.standings.rows).toHaveLength(600);
    expect(snapshot.crossTable.rows).toHaveLength(600);
    expect(elapsed).toBeLessThan(5000);
  });

  it("builds every report and export without blowing up", () => {
    const snapshot = snapshotFixture(raw);
    const start = performance.now();
    const reports = buildAllReports(snapshot, snapshot.standings, snapshot.crossTable);
    const csv = buildExport("standings", "csv", {
      snapshot,
      standings: snapshot.standings,
      crossTable: snapshot.crossTable,
    });
    const elapsed = performance.now() - start;

    expect(reports).toHaveLength(2 + snapshot.tournament.num_rounds);
    expect(csv.content.split("\r\n")).toHaveLength(601);
    expect(elapsed).toBeLessThan(3000);
  });
});
