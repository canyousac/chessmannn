// @vitest-environment jsdom
// Mobile tournaments filters: the Type filter lives inside the filters
// popover, not as a standalone segmented row on the page.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from "@tanstack/react-router";
import { MobileTournamentsList } from "@/components/tournaments/mobile/MobileTournamentsList";
import type { Tournament } from "@/services/tournament/tournaments.functions";
import type { EventSummary } from "@/services/events/events.types";

afterEach(() => cleanup());

const tournament = (id: string, eventId: string | null): Tournament =>
  ({
    id,
    name: `Tournament ${id}`,
    event_id: eventId,
    start_date: "2026-10-10",
    end_date: null,
    status: "published",
    visibility: "public",
    pairing_system: "dutch_swiss",
    rounds: 3,
    created_at: "2026-09-01T00:00:00.000Z",
    updated_at: "2026-09-01T00:00:00.000Z",
  }) as unknown as Tournament;

const event = (id: string): EventSummary =>
  ({
    id,
    name: `Event ${id}`,
    created_at: "2026-09-02T00:00:00.000Z",
  }) as unknown as EventSummary;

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

function renderList() {
  return renderWithRouter(
    <MobileTournamentsList
      tournaments={[tournament("t1", "e1"), tournament("t2", null)]}
      events={[event("e1")]}
      loading={false}
      search=""
      onSearchChange={() => {}}
      archiveFilter="active"
      onArchiveFilterChange={() => {}}
    />,
  );
}

describe("MobileTournamentsList filters", () => {
  it("does not render a standalone Type segment on the page", () => {
    renderList();
    expect(screen.queryByRole("button", { name: /Standalone/ })).toBeNull();
  });

  it("offers Show, Status and Type inside the filters popover", async () => {
    renderList();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fireEvent.click(screen.getByRole("button", { name: "Filter tournaments" }));
    const dialog = screen.getByRole("dialog");
    for (const label of ["Show", "Status", "Type"]) {
      expect(within(dialog).getByRole("group", { name: label })).toBeTruthy();
    }
    expect(within(dialog).getByRole("button", { name: /Standalone \(1\)/ })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /Events \(1\)/ })).toBeTruthy();
  });

  it("keeps the owner scope inside the filters popover when assignments exist", async () => {
    const onOwnershipChange = vi.fn();
    renderWithRouter(
      <MobileTournamentsList
        tournaments={[tournament("t1", "e1"), tournament("t2", null)]}
        events={[event("e1")]}
        loading={false}
        search=""
        onSearchChange={() => {}}
        archiveFilter="active"
        onArchiveFilterChange={() => {}}
        showOwnership
        ownership="all"
        onOwnershipChange={onOwnershipChange}
      />,
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    // No standalone owner row outside the filter button.
    expect(screen.queryByRole("group", { name: "Owner tournaments" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Filter tournaments" }));
    const dialog = screen.getByRole("dialog");
    const group = within(dialog).getByRole("group", { name: "Owner" });
    expect(within(group).getAllByRole("button")).toHaveLength(3);
    fireEvent.click(within(group).getByRole("button", { name: /Assigned to me/ }));
    expect(onOwnershipChange).toHaveBeenCalledWith("assigned");
  });

  it("omits the owner scope when no assignments exist", async () => {
    renderList();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fireEvent.click(screen.getByRole("button", { name: "Filter tournaments" }));
    expect(within(screen.getByRole("dialog")).queryByRole("group", { name: "Owner" })).toBeNull();
  });
});
