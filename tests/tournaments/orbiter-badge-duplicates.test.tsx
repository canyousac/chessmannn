// @vitest-environment jsdom
/**
 * Duplicate Arbiter badges: one badge per granted scope.
 *
 * When an event header carries the Arbiter badge, the tournament rows nested
 * inside it are reached through that same grant and must stay plain. Standalone
 * tournaments keep their own badge, and a tournament-only grant still marks its
 * own row when the parent event header shows nothing.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from "@tanstack/react-router";
import { EventGroup, StandaloneRow } from "@/components/tournaments/TournamentsBrowser";
import { MobileTournamentsList } from "@/components/tournaments/mobile/MobileTournamentsList";
import type { Tournament } from "@/services/tournament/tournaments.functions";
import type { EventSummary } from "@/services/events/events.types";
import type { AssignmentInfo } from "@/services/academy/cross-org-assignments";

afterEach(() => cleanup());

const host: AssignmentInfo = {
  hostOrganizationId: "host-org",
  hostName: "Player B Academy",
  permissions: ["players", "rounds"],
};

const tournament = (
  id: string,
  eventId: string | null,
  assignment: AssignmentInfo | null = null,
): Tournament =>
  ({
    id,
    name: `Tournament ${id}`,
    slug: id,
    event_id: eventId,
    status: "published",
    visibility: "public",
    pairing_system: "dutch_swiss",
    num_rounds: 3,
    player_count: 8,
    rounds: 3,
    start_date: "2026-10-10",
    end_date: null,
    created_at: "2026-09-01T00:00:00.000Z",
    updated_at: "2026-09-01T00:00:00.000Z",
    assignment,
  }) as unknown as Tournament;

const event = (id: string, assignment: AssignmentInfo | null = null): EventSummary =>
  ({
    id,
    name: `Event ${id}`,
    status: "published",
    start_date: "2026-10-10",
    venue: "Hall 1",
    assignment,
    created_at: "2026-09-02T00:00:00.000Z",
  }) as unknown as EventSummary;

function renderGroup(props: Partial<React.ComponentProps<typeof EventGroup>> = {}) {
  return render(
    <EventGroup
      event={event("e1")}
      tournaments={[tournament("t1", "e1"), tournament("t2", "e1")]}
      onOpenEvent={() => {}}
      onOpenTournament={() => {}}
      {...props}
    />,
  );
}

function renderWithRouter(ui: React.ReactNode) {
  const root = createRootRoute({ component: () => <Outlet /> });
  const index = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <>{ui}</>,
  });
  const router = createRouter({
    routeTree: root.addChildren([index]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

async function renderMobile(
  props: Partial<React.ComponentProps<typeof MobileTournamentsList>> = {},
) {
  renderWithRouter(
    <MobileTournamentsList
      tournaments={[tournament("t1", "e1"), tournament("t2", null)]}
      events={[event("e1")]}
      loading={false}
      search=""
      onSearchChange={() => {}}
      archiveFilter="active"
      onArchiveFilterChange={() => {}}
      {...props}
    />,
  );
  // The mobile shell settles one tick after mount.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const nestedRow = (name: string) =>
  screen.getByRole("button", { name: new RegExp(`^${name}`, "i") });

describe("desktop event group", () => {
  it("shows the badge on the event header only for a whole-event grant", () => {
    renderGroup({ hasOrbiterGrant: true, orbiterTournamentIds: ["t1", "t2"] });
    expect(screen.getAllByTestId("orbiter-badge")).toHaveLength(1);
    within(row("EVENT E1")).getByTestId("orbiter-badge");
    for (const name of ["TOURNAMENT T1", "TOURNAMENT T2"]) {
      expect(within(row(name)).queryByTestId("orbiter-badge")).toBeNull();
    }
  });

  it("shows the badge on the event header only for a cross-organization event assignment", () => {
    renderGroup({
      event: event("e1", host),
      tournaments: [tournament("t1", "e1", host), tournament("t2", "e1", host)],
    });
    expect(screen.getAllByTestId("orbiter-badge")).toHaveLength(1);
    within(row("EVENT E1")).getByTestId("orbiter-badge");
  });

  it("keeps the badge on a tournament row when the parent event header shows none", () => {
    renderGroup({ orbiterTournamentIds: ["t1"] });
    expect(screen.getAllByTestId("orbiter-badge")).toHaveLength(1);
    within(row("TOURNAMENT T1")).getByTestId("orbiter-badge");
    expect(within(row("TOURNAMENT T2")).queryByTestId("orbiter-badge")).toBeNull();
  });

  it("shows no badge for an event reached through academy membership alone", () => {
    renderGroup();
    expect(screen.queryByTestId("orbiter-badge")).toBeNull();
  });

  it("keeps tournament names, rounds, players and status unchanged", () => {
    renderGroup({ hasOrbiterGrant: true, orbiterTournamentIds: ["t1", "t2"] });
    const text = row("TOURNAMENT T1").textContent ?? "";
    expect(text).toContain("TOURNAMENT T1");
    expect(text).toContain("3 rounds");
    expect(text).toContain("8 players");
    expect(text).toContain("Published");
  });
});

describe("desktop standalone tournament", () => {
  it("keeps the badge beside an assigned standalone tournament", () => {
    render(<StandaloneRow tournament={tournament("t9", null)} hasOrbiterGrant onOpen={() => {}} />);
    expect(screen.getAllByTestId("orbiter-badge")).toHaveLength(1);
  });

  it("keeps the badge beside a cross-organization standalone assignment", () => {
    render(<StandaloneRow tournament={tournament("t9", null, host)} onOpen={() => {}} />);
    expect(screen.getAllByTestId("orbiter-badge")).toHaveLength(1);
  });
});

describe("mobile tournament cards", () => {
  it("badges the event header only, not the tournaments nested inside it", async () => {
    await renderMobile({ orbiterEventIds: ["e1"], orbiterTournamentIds: ["t1", "t2"] });
    // event header + the standalone tournament; the nested row stays plain
    expect(screen.getAllByTestId("orbiter-badge")).toHaveLength(2);
    expect(within(nestedRow("Tournament t1")).queryByTestId("orbiter-badge")).toBeNull();
  });

  it("keeps the badge on a nested tournament when its event header shows none", async () => {
    await renderMobile({ orbiterTournamentIds: ["t1"] });
    expect(screen.getAllByTestId("orbiter-badge")).toHaveLength(1);
    within(nestedRow("Tournament t1")).getByTestId("orbiter-badge");
  });

  it("keeps the badge on a standalone tournament", async () => {
    await renderMobile({ orbiterTournamentIds: ["t2"] });
    expect(screen.getAllByTestId("orbiter-badge")).toHaveLength(1);
    within(nestedRow("Tournament t2")).getByTestId("orbiter-badge");
  });

  it("shows no badge when access comes from academy membership alone", async () => {
    await renderMobile();
    expect(screen.queryByTestId("orbiter-badge")).toBeNull();
  });
});
