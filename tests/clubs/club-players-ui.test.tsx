// @vitest-environment jsdom
// Club detail player table + tournament players club link.
import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  Outlet,
} from "@tanstack/react-router";
import { ClubLink } from "@/components/clubs/ClubLink";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { clearVisible, filterPlayers, selectAllVisible } from "@/services/club/enrollment-sources";
import type { PlayerSummary } from "@/services/club/clubs.types";

const clubRoute = readFileSync("src/routes/_authenticated/clubs.$id.tsx", "utf8");
const playersPanel = readFileSync("src/components/tournaments/TournamentPlayersPanel.tsx", "utf8");

function member(id: string, name: string, extra: Partial<PlayerSummary> = {}): PlayerSummary {
  return {
    id,
    name,
    rating: 0,
    federation: null,
    club_id: null,
    club_name: null,
    player_type: "standard" as PlayerSummary["player_type"],
    ...extra,
  };
}

function renderWithRouter(ui: React.ReactNode) {
  const root = createRootRoute({ component: () => <Outlet /> });
  const index = createRoute({ getParentRoute: () => root, path: "/", component: () => <>{ui}</> });
  const club = createRoute({
    getParentRoute: () => root,
    path: "/clubs/$id",
    component: () => <div>club detail</div>,
  });
  const router = createRouter({
    routeTree: root.addChildren([index, club]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("club detail player rows", () => {
  it("renders player avatars", () => {
    const { container } = render(
      <PlayerAvatar name="amul devis" playerId="738d15ad-5884-46ae-afa8-4bd9c4107d04" />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).toContain("/avatars/");
  });

  it("uses the same avatar component as Tournament Players", () => {
    expect(clubRoute).toContain('from "@/components/players/PlayerAvatar"');
    expect(playersPanel).toContain('from "@/components/players/PlayerAvatar"');
    expect(clubRoute).toContain("<PlayerAvatar");
    expect(clubRoute).toContain("avatarSlug={p.avatar_slug ?? null}");
  });

  it("keeps Select all visible in the toolbar", () => {
    expect(clubRoute).toContain('aria-label="Select all players"');
    expect(clubRoute).toContain("selectAllVisible(selected, visible)");
    expect(clubRoute).toContain("clearVisible(selected, visible)");
    expect(clubRoute).toContain("Remove selected (");
  });

  it("uses real club member data, not hardcoded rows", () => {
    expect(clubRoute).toContain("listClubMembers");
    expect(clubRoute).not.toMatch(/amul devis|anjali Kumabar/);
  });
});

describe("visible selection logic", () => {
  const members = [member("a", "amul devis"), member("b", "anjali Kumabar"), member("c", "gukesh")];

  it("selects every visible player", () => {
    const next = selectAllVisible(new Set<string>(), members);
    expect(next.size).toBe(3);
  });

  it("does not select players hidden by the search", () => {
    const visible = filterPlayers(members, { search: "an" });
    const next = selectAllVisible(new Set<string>(), visible);
    expect([...next]).toEqual(visible.map((m) => m.id));
    expect(next.has("c")).toBe(false);
  });

  it("is idempotent", () => {
    const once = selectAllVisible(new Set<string>(), members);
    expect(selectAllVisible(once, members).size).toBe(3);
  });

  it("clears the selection", () => {
    const once = selectAllVisible(new Set<string>(), members);
    expect(clearVisible(once, members).size).toBe(0);
  });
});

describe("club affiliation link", () => {
  it("links a player's club to the club detail route", async () => {
    const { findByRole } = renderWithRouter(<ClubLink clubId="club-1" clubName="Under 11" />);
    const link = await findByRole("link", { name: "Under 11" });
    expect(link.getAttribute("href")).toBe("/clubs/club-1");
  });

  it("renders a non-clickable dash without a club", async () => {
    const { findByText, container } = renderWithRouter(<ClubLink clubId={null} clubName={null} />);
    await findByText("—");
    expect(container.querySelector("a")).toBeNull();
  });

  it("is wired into the Tournament Players club column", () => {
    expect(playersPanel).toContain("<ClubLink clubId={e.player.club_id}");
    expect(clubRoute).toContain("<ClubLink clubId={p.club_id}");
  });
});

describe("existing club actions remain wired", () => {
  it("keeps add, import and create tournament", () => {
    expect(clubRoute).toContain("AddPlayerMenu");
    expect(clubRoute).toContain("ImportPlayersDialog");
    expect(clubRoute).toContain("TournamentForm");
    expect(clubRoute).toContain("removePlayersFromList");
  });

  it("keeps organization authorization on membership reads", () => {
    const service = readFileSync("src/services/club/clubGroups.functions.ts", "utf8");
    expect(service).toContain("requireSupabaseAuth");
    expect(service).toContain("authorizeClubMembershipWrite");
    expect(service).not.toContain("service_role");
  });
});
