// @vitest-environment jsdom
// Mobile Clubs UI: real data rendering, card navigation and control isolation.
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from "@tanstack/react-router";
import { MobileClubsList } from "@/components/clubs/mobile/MobileClubsList";
import { MobileClubDetail } from "@/components/clubs/mobile/MobileClubDetail";
import type { ClubSummary, PlayerSummary } from "@/services/club/clubs.types";

const listRoute = readFileSync("src/routes/_authenticated/clubs.index.tsx", "utf8");
const clubRoute = readFileSync("src/routes/_authenticated/clubs.$id.tsx", "utf8");
const bottomNav = readFileSync("src/components/mobile/MobileBottomNav.tsx", "utf8");

// No global setup file in this project, so unmount between assertions.
afterEach(() => cleanup());

const club = (over: Partial<ClubSummary> = {}): ClubSummary =>
  ({
    id: "club-1",
    name: "Saturday squad",
    description: "Weekend regulars",
    logo_url: null,
    organization_id: "org-1",
    created_at: "2026-01-05T00:00:00.000Z",
    updated_at: "2026-01-05T00:00:00.000Z",
    player_count: 3,
    ...over,
  }) as ClubSummary;

const player = (id: string, name: string): PlayerSummary => ({
  id,
  name,
  rating: 1420,
  federation: "IND",
  club_id: "club-1",
  club_name: "Saturday squad",
  player_type: "standard" as PlayerSummary["player_type"],
});

function renderWithRouter(ui: React.ReactNode) {
  const root = createRootRoute({ component: () => <Outlet /> });
  const index = createRoute({ getParentRoute: () => root, path: "/", component: () => <>{ui}</> });
  const clubs = createRoute({
    getParentRoute: () => root,
    path: "/clubs",
    component: () => <div>clubs</div>,
  });
  const detail = createRoute({
    getParentRoute: () => root,
    path: "/clubs/$id",
    component: () => <div>club detail</div>,
  });
  const router = createRouter({
    routeTree: root.addChildren([index, clubs, detail]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("mobile clubs list", () => {
  it("shows the Apple-style title, subtitle and real club data", async () => {
    const { findByText, findByRole } = renderWithRouter(
      <MobileClubsList
        clubs={[club()]}
        loading={false}
        search=""
        onSearchChange={() => {}}
        onNew={() => {}}
        onOpenActions={() => {}}
      />,
    );
    await findByText("Clubs");
    await findByText("Reusable groups of players. A player can belong to many clubs.");
    await findByText("Weekend regulars");
    await findByText("3 players");
    const link = await findByRole("link", { name: /Saturday squad/ });
    expect(link.getAttribute("href")).toBe("/clubs/club-1");
  });

  it("opens the action sheet from the more button without navigating", async () => {
    const onOpenActions = vi.fn();
    const { findByRole } = renderWithRouter(
      <MobileClubsList
        clubs={[club()]}
        loading={false}
        search=""
        onSearchChange={() => {}}
        onNew={() => {}}
        onOpenActions={onOpenActions}
      />,
    );
    const more = await findByRole("button", { name: "Actions for Saturday squad" });
    fireEvent.click(more);
    expect(onOpenActions).toHaveBeenCalledTimes(1);
    // The card link is a sibling, so the click never reaches it.
    expect(more.closest("a")).toBeNull();
  });

  it("falls back to a subtle placeholder for an empty description", async () => {
    const { findByText } = renderWithRouter(
      <MobileClubsList
        clubs={[club({ description: null })]}
        loading={false}
        search=""
        onSearchChange={() => {}}
        onNew={() => {}}
        onOpenActions={() => {}}
      />,
    );
    await findByText("—");
  });
});

describe("mobile club detail", () => {
  const base = {
    clubName: "Saturday squad",
    clubDescription: "Weekend regulars",
    memberCount: 2,
    loading: false,
    search: "",
    onSearchChange: () => {},
    onToggle: () => {},
    onRemoveSelected: () => {},
    removing: false,
    onAddPlayer: () => {},
    onOpenAddOptions: () => {},
    onCreateTournament: () => {},
  };

  it("renders real club members with selection, rating and federation", async () => {
    const { findByText, findAllByText, findByRole } = renderWithRouter(
      <MobileClubDetail
        {...base}
        players={[player("p1", "Asha R"), player("p2", "Vikram S")]}
        selected={new Set()}
      />,
    );
    await findByText("Saturday squad");
    await findByText("2 players");
    await findByText("Asha R");
    expect(await findAllByText("Rating 1420 · Federation IND")).toHaveLength(2);
    await findByRole("checkbox", { name: "Select Asha R" });
    expect((await findByRole("link", { name: "Clubs" })).getAttribute("href")).toBe("/clubs");
  });

  it("disables Remove selected until a player is selected", async () => {
    const { findByRole, unmount } = renderWithRouter(
      <MobileClubDetail {...base} players={[player("p1", "Asha R")]} selected={new Set()} />,
    );
    const empty = (await findByRole("button", {
      name: "Remove selected (0)",
    })) as HTMLButtonElement;
    expect(empty.disabled).toBe(true);
    unmount();

    const withSelection = renderWithRouter(
      <MobileClubDetail {...base} players={[player("p1", "Asha R")]} selected={new Set(["p1"])} />,
    );
    const active = (await withSelection.findByRole("button", {
      name: "Remove selected (1)",
    })) as HTMLButtonElement;
    expect(active.disabled).toBe(false);
  });
});

describe("mobile clubs wiring", () => {
  it("keeps the existing queries, mutations and dialogs", () => {
    expect(listRoute).toContain("<MobileClubsList");
    expect(listRoute).toContain("clubs={data ?? []}");
    expect(listRoute).toContain("duplicateMut.mutate(actionsFor.id)");
    expect(listRoute).toContain("deleteMut.mutate(actionsFor.id)");
    expect(clubRoute).toContain("<MobileClubDetail");
    expect(clubRoute).toContain("onCreateTournament={openCreateTournament}");
    expect(clubRoute).toContain("onOpenAddOptions={() => setOpenAddOptions(true)}");
    // Mobile renders the very same dialog instances as desktop.
    expect(clubRoute).toContain("{dialogs}");
  });

  it("keeps the desktop layout branch intact", () => {
    expect(listRoute).toContain("<Table>");
    expect(clubRoute).toContain("<Table>");
    expect(listRoute).toContain('<CenterTableFrame className="bg-surface-0">');
    expect(clubRoute).toContain('<CenterTableFrame className="hidden bg-surface-0 sm:block">');
    expect(clubRoute).toContain("flex w-full flex-wrap items-center gap-2 sm:w-auto");
  });

  it("matches tournament player cards on mobile club detail", () => {
    const detail = readFileSync("src/components/clubs/mobile/MobileClubDetail.tsx", "utf8");
    expect(detail).toContain('className="min-w-0 space-y-2" aria-label="Players"');
    expect(detail).toContain("border-hairline bg-surface-1");
    expect(detail).toContain("rounded-xl border p-3");
  });

  it("promotes Clubs to a primary mobile destination without a second sidebar", () => {
    expect(bottomNav).toContain('{ to: "/clubs", label: "Clubs", icon: UsersThree }');
    expect(bottomNav).toContain("md:hidden");
    expect(bottomNav).not.toContain("Open navigation");
  });
});
