// @vitest-environment jsdom
// Dashboard UI cleanup — the Events Overview card is removed, but Player
// Participation remains and the Events page/navigation are untouched.

import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PlayerParticipationCard } from "@/components/dashboard/PlayerParticipationCard";
import type { ParticipationOverview } from "@/services/dashboard/dashboard.types";

// Recharts ResponsiveContainer requires ResizeObserver in jsdom.
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverMock);

const DASHBOARD_SOURCE = readFileSync(
  resolve(process.cwd(), "src/routes/_authenticated/dashboard.tsx"),
  "utf8",
);

const SIDEBAR_SOURCE = readFileSync(
  resolve(process.cwd(), "src/components/layout/WorkspaceSidebar.tsx"),
  "utf8",
);

const EVENTS_ROUTE_SOURCE = readFileSync(
  resolve(process.cwd(), "src/routes/_authenticated/events.index.tsx"),
  "utf8",
);

describe("Events Overview card removed from Dashboard", () => {
  it("no longer imports or renders the EventsOverviewCard component", () => {
    expect(DASHBOARD_SOURCE).not.toContain("EventsOverviewCard");
  });

  it("no longer contains 'Events Overview' heading text", () => {
    expect(DASHBOARD_SOURCE).not.toContain("Events Overview");
  });

  it("no longer fetches status overview data", () => {
    expect(DASHBOARD_SOURCE).not.toContain("statusOverviewQueryOptions");
    expect(DASHBOARD_SOURCE).not.toContain("getStatusOverview");
  });

  it("still renders Player Participation", () => {
    expect(DASHBOARD_SOURCE).toContain("PlayerParticipationCard");
  });
});

describe("Player Participation card renders independently", () => {
  const overview: ParticipationOverview = {
    totalPlayers: 42,
    totalEvents: 5,
    totalTournaments: 3,
    series: [
      {
        key: "2026-06",
        month: "June",
        shortMonth: "Jun",
        events: 1,
        tournaments: 1,
        players: 10,
      },
      {
        key: "2026-07",
        month: "July",
        shortMonth: "Jul",
        events: 2,
        tournaments: 1,
        players: 20,
      },
      {
        key: "2026-08",
        month: "August",
        shortMonth: "Aug",
        events: 2,
        tournaments: 1,
        players: 12,
      },
    ],
  };

  it("renders the card title and KPIs with data", () => {
    render(
      <PlayerParticipationCard
        data={overview}
        isLoading={false}
        isError={false}
        period="last-6-months"
        onPeriodChange={() => {}}
      />,
    );

    expect(screen.queryByText("Player Participation")).toBeTruthy();
    expect(screen.queryByText("42")).toBeTruthy();
    expect(screen.queryByText("Players")).toBeTruthy();
    expect(screen.queryByText("5")).toBeTruthy();
    expect(screen.queryAllByText("Events").length).toBeGreaterThan(0);
    expect(screen.queryByText("3")).toBeTruthy();
    expect(screen.queryAllByText("Tournaments").length).toBeGreaterThan(0);

    cleanup();
  });

  it("renders the empty state when the series has no activity", () => {
    const empty: ParticipationOverview = {
      totalPlayers: 0,
      totalEvents: 0,
      totalTournaments: 0,
      series: [
        {
          key: "2026-08",
          month: "August",
          shortMonth: "Aug",
          events: 0,
          tournaments: 0,
          players: 0,
        },
      ],
    };

    render(
      <PlayerParticipationCard
        data={empty}
        isLoading={false}
        isError={false}
        period="this-month"
        onPeriodChange={() => {}}
      />,
    );

    expect(screen.queryByText("No participation data available")).toBeTruthy();

    cleanup();
  });
});

describe("legacy Events management path is retired", () => {
  it("redirects the old Events list to Tournaments", () => {
    expect(EVENTS_ROUTE_SOURCE).toContain('createFileRoute("/_authenticated/events/")');
    expect(EVENTS_ROUTE_SOURCE).toContain('redirect({ to: "/workspace/tournaments"}');
  });

  it("has no Events navigation item in the workspace sidebar", () => {
    expect(SIDEBAR_SOURCE).not.toContain('to: "/events"');
  });
});
