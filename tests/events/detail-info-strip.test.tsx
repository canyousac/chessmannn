// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DetailInfoStrip } from "@/components/common/DetailInfoStrip";

afterEach(cleanup);

describe("shared detail information strip", () => {
  it("shows event dates, venue, location, players, and sections", () => {
    render(
      <DetailInfoStrip
        startDate="2026-10-01"
        endDate="2026-10-17"
        venue="RMZ"
        location="Bengaluru"
        playerCount={13}
        sectionCount={2}
      />,
    );
    expect(screen.getByText("Oct 1, 2026 – Oct 17, 2026")).toBeTruthy();
    expect(screen.getByText("RMZ")).toBeTruthy();
    expect(screen.getByText("Bengaluru")).toBeTruthy();
    expect(screen.getByText("13")).toBeTruthy();
    expect(screen.getByText("2 sections")).toBeTruthy();
  });

  it("shows tournament rounds and inherited event context", () => {
    render(
      <DetailInfoStrip
        startDate="2026-10-01"
        endDate="2026-10-17"
        venue="RMZ"
        location="Bengaluru"
        venueInherited
        dateInherited
        playerCount={24}
        currentRound={3}
        totalRounds={7}
      />,
    );
    expect(screen.getByText("Round 3 of 7")).toBeTruthy();
    expect(screen.getAllByText(/inherited from event/)).toHaveLength(2);
  });

  it("keeps a complete layout when schedule and venue are missing", () => {
    render(<DetailInfoStrip playerCount={0} currentRound={0} totalRounds={5} />);
    expect(screen.getByText("Dates TBC")).toBeTruthy();
    expect(screen.getByText("Schedule to be confirmed")).toBeTruthy();
    expect(screen.getByText("Location to be confirmed")).toBeTruthy();
  });
});
