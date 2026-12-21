// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { PublicTournamentMobile } from "@/components/public/mobile/PublicTournamentMobile";
import { snapshotFixture, rawFixture } from "./fixtures";

vi.mock("@tanstack/react-router", () => ({ Link: () => null }));
vi.mock("@/components/public/PublicResultsHeader", () => ({ PublicResultsHeader: () => null }));
vi.mock("@/components/public/ResultsStandingsTable", () => ({ ResultsStandingsTable: () => null }));
vi.mock("@/components/playoffs/BracketView", () => ({ BracketView: () => null }));
vi.mock("@/components/final-results/FinalResultsView", () => ({ FinalResultsView: () => null }));

afterEach(cleanup);

describe("public tournament display status", () => {
  it.each([
    ["published", 0],
    ["running", 1],
  ])("resolves a public stored draft as %s at round %i", (expectedStatus, currentRound) => {
    const raw = rawFixture();
    const snapshot = snapshotFixture({
      ...raw,
      tournament: { ...raw.tournament, status: "draft", current_round: currentRound },
      rounds: [],
    });
    const { container } = render(
      <PublicTournamentMobile
        slug={snapshot.tournament.slug}
        snapshot={snapshot}
        standings={snapshot.standings}
        crossTable={snapshot.crossTable}
        playoff={null}
        configurationReview={false}
        live={false}
        tab="results"
        onTabChange={vi.fn()}
        onRoundChange={vi.fn()}
      />,
    );
    expect(
      container.querySelector("[data-tournament-status]")?.getAttribute("data-tournament-status"),
    ).toBe(expectedStatus);
  });
});
