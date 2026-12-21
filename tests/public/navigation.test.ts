import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  normalizePublicTournamentTab,
  PUBLIC_TOURNAMENT_TABS,
} from "@/lib/tournaments/public-tabs";

const publicRoute = readFileSync("src/routes/t.$slug.index.tsx", "utf8");
const resultsView = readFileSync("src/components/public/PublicTournamentResults.tsx", "utf8");

describe("public tournament navigation", () => {
  it("exposes exactly Results, Pairings, and Players", () => {
    expect(PUBLIC_TOURNAMENT_TABS).toEqual(["results", "pairings", "players"]);
    expect(publicRoute).toContain('results: "Results"');
    expect(publicRoute).toContain('pairings: "Pairings"');
    expect(publicRoute).toContain('players: "Players"');
    expect(publicRoute).toContain("PUBLIC_TOURNAMENT_TABS.map");
  });

  it("makes Results canonical and safely resolves legacy tabs", () => {
    expect(normalizePublicTournamentTab(undefined)).toBe("results");
    expect(normalizePublicTournamentTab("not-a-tab")).toBe("results");
    for (const legacy of [
      "standings",
      "cross-table",
      "crosstable",
      "final-results",
      "final",
      "playoff",
    ]) {
      expect(normalizePublicTournamentTab(legacy)).toBe("results");
    }
    expect(normalizePublicTournamentTab("pairings")).toBe("pairings");
    expect(normalizePublicTournamentTab("players")).toBe("players");
  });

  it("reuses the standings report and shows round scores with the published rounds", () => {
    const shared = readFileSync("src/components/public/ResultsStandingsTable.tsx", "utf8");
    expect(resultsView).toContain(
      "<ResultsStandingsTable snapshot={{ ...snapshot, standings }} />",
    );
    expect(shared).toContain("buildStandingsReport(snapshot, snapshot.standings)");
    expect(shared).toContain("table={filteredReport}");
    expect(shared).toContain("rounds={snapshot.rounds}");
  });

  it("does not duplicate final standings when there is no playoff", () => {
    expect(resultsView).toContain("(playoff || configurationReview) &&");
    expect(resultsView).toContain("<FinalResultsView");
  });
});
