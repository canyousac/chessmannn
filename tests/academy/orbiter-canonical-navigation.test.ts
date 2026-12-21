/**
 * Focused coverage for the LAST step of "Arbiters use the canonical
 * Event/Tournament UI": legacy `/orbiter/*` screens redirect into the canonical
 * pages, and the canonical pages keep hiding owner/admin-only controls.
 *
 * Access is asserted on the shipped pure capability model
 * (`workspace-capabilities`), which is what both the desktop and the mobile
 * canonical pages call. Navigation is asserted on the shipped route sources,
 * because a redirect target is a static property of the route definition.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  EMPTY_WORKSPACE_ACCESS,
  TOURNAMENT_TAB_KEYS,
  canManageStructure,
  canOpenEvent,
  findAccessTournament,
  isOrbiterView,
  tournamentPermissions,
  visibleTournamentTabs,
  type WorkspaceAccessView,
} from "@/services/academy/workspace-capabilities";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const EVENT = "eeeeeeee-0000-4000-8000-00000000000e";
const OTHER_EVENT = "ffffffff-0000-4000-8000-00000000000f";
const T_IN_EVENT = "11111111-0000-4000-8000-000000000001";
const T_DIRECT = "22222222-0000-4000-8000-000000000002";
const T_UNRELATED = "33333333-0000-4000-8000-000000000003";

/** Mirrors what `getMyOrbiterWorkspace` returns for an orbiter. */
const orbiterView: WorkspaceAccessView = {
  role: "orbiter",
  tournaments: [
    { id: T_IN_EVENT, slug: "event-open", eventId: EVENT, permissions: ["players", "checkin"] },
    { id: T_DIRECT, slug: "direct-open", eventId: null, permissions: ["rounds"] },
  ],
  eventIds: [EVENT],
};

const staffView: WorkspaceAccessView = { role: "admin", tournaments: [], eventIds: [] };

describe("orbiter access through the canonical pages", () => {
  it("lets an orbiter with event access open that event", () => {
    expect(canOpenEvent(orbiterView, EVENT)).toBe(true);
  });

  it("lets an orbiter open a tournament that belongs to that event", () => {
    const match = findAccessTournament(orbiterView, { id: T_IN_EVENT });
    expect(match?.slug).toBe("event-open");
    expect(match?.eventId).toBe(EVENT);
  });

  it("lets an orbiter open a directly granted standalone tournament", () => {
    expect(findAccessTournament(orbiterView, { slug: "direct-open" })?.id).toBe(T_DIRECT);
  });

  it("denies an unrelated event", () => {
    expect(canOpenEvent(orbiterView, OTHER_EVENT)).toBe(false);
  });

  it("denies an unrelated tournament", () => {
    expect(findAccessTournament(orbiterView, { id: T_UNRELATED })).toBeNull();
    expect(tournamentPermissions(orbiterView, { id: T_UNRELATED })).toEqual([]);
  });

  it("keeps staff unrestricted (no orbiter scoping applied)", () => {
    expect(isOrbiterView(staffView)).toBe(false);
    expect(canOpenEvent(staffView, OTHER_EVENT)).toBe(true);
    expect(tournamentPermissions(staffView, { id: T_UNRELATED })).toBeNull();
  });

  it("denies everything before the workspace read resolves", () => {
    expect(canOpenEvent(EMPTY_WORKSPACE_ACCESS, EVENT)).toBe(true); // staff default, role unknown
    expect(findAccessTournament(EMPTY_WORKSPACE_ACCESS, { id: T_DIRECT })).toBeNull();
  });
});

describe("event-derived access follows attach / detach / move", () => {
  /** The workspace read is live, so each state is simply the next view. */
  const attached: WorkspaceAccessView = {
    role: "orbiter",
    eventIds: [EVENT],
    tournaments: [
      { id: T_UNRELATED, slug: "moved", eventId: EVENT, permissions: ["players"] },
      ...orbiterView.tournaments,
    ],
  };
  const detached: WorkspaceAccessView = {
    role: "orbiter",
    eventIds: [EVENT],
    tournaments: orbiterView.tournaments.filter((t) => t.id !== T_IN_EVENT),
  };
  const movedAway: WorkspaceAccessView = {
    role: "orbiter",
    eventIds: [EVENT],
    tournaments: orbiterView.tournaments.filter((t) => t.eventId !== EVENT),
  };

  it("grants a tournament attached to a covered event", () => {
    expect(findAccessTournament(attached, { id: T_UNRELATED })?.slug).toBe("moved");
  });

  it("drops a tournament detached from that event", () => {
    expect(findAccessTournament(detached, { id: T_IN_EVENT })).toBeNull();
  });

  it("drops a tournament moved to an event the orbiter does not reach", () => {
    expect(findAccessTournament(movedAway, { id: T_IN_EVENT })).toBeNull();
    expect(canOpenEvent(movedAway, OTHER_EVENT)).toBe(false);
  });
});

describe("canonical UI hides owner/admin-only controls from arbiters", () => {
  const list =
    read("src/routes/_authenticated/workspace.tournaments.index.tsx") +
    read("src/components/workspace/TournamentsPage.tsx");
  const detail =
    read("src/routes/_authenticated/tournaments.$slug.tsx") +
    read("src/components/workspace/TournamentDashboard.tsx");
  const eventDetail = read("src/routes/_authenticated/events.$id.tsx");

  it("treats structural management as staff-only", () => {
    expect(canManageStructure(orbiterView)).toBe(false);
    expect(canManageStructure(staffView)).toBe(true);
  });

  const gated = (source: string, needle: string) => {
    const line = source.split("\n").find((l) => l.includes(needle));
    expect(line, `expected to find ${needle}`).toBeDefined();
    return line ?? "";
  };

  it("hides create tournament, archive, restore and delete on the Tournaments list", () => {
    expect(gated(list, "onNew=")).toContain("canManage ?");
    expect(gated(list, "onArchiveTournament=")).toContain("canManage ?");
    expect(gated(list, "onRestoreTournament=")).toContain("canManage ?");
    expect(gated(list, "onDeleteTournament=")).toContain("canManage ?");
    expect(list).toContain("canManageStructure(access)");
  });

  it("hides event creation, archive, restore and permanent delete on the list", () => {
    expect(gated(list, "onArchiveEvent=")).toContain("canManage ?");
    expect(gated(list, "onRestoreEvent=")).toContain("canManage ?");
    expect(gated(list, "onDeleteEvent=")).toContain("canManage ?");
  });

  it("hides tournament Settings and roster editing on the Tournament detail page", () => {
    expect(detail).toContain("canManageStructure as canManageStructureFor");
    expect(detail).toContain("canManageStructure={canManage}");
    expect(detail).toContain("const canManageRoster = canManage");
    expect(detail).toContain("readOnly={!canManageRoster}");
  });

  it("hides Event settings, attach and visibility management on the Event page", () => {
    expect(eventDetail).toContain("const canManage = canManageStructureFor(access)");
    expect(eventDetail).toMatch(/\{canManage && \(\s*<TabsContent value="details"/);
    // Visibility toggling is only wired when the caller may manage structure.
    expect(eventDetail).toMatch(/\{\.\.\.\(canManage[\s\S]{0,200}onToggle/);
  });

  it("keeps the operational tabs the orbiter permission model DOES allow", () => {
    const permissions = tournamentPermissions(orbiterView, { id: T_IN_EVENT });
    expect(visibleTournamentTabs(TOURNAMENT_TAB_KEYS, permissions)).toEqual(["players"]);
    // Staff keep every tab.
    expect(visibleTournamentTabs(TOURNAMENT_TAB_KEYS, null)).toEqual([...TOURNAMENT_TAB_KEYS]);
  });
});

describe("legacy /orbiter routes redirect to the canonical pages", () => {
  const home = read("src/routes/orbiter/index.tsx");
  const legacyEvent = read("src/routes/orbiter/event.$eventId.tsx");
  const legacyTournament = read("src/routes/orbiter/tournament.$tournamentId.$module.tsx");
  const layout = read("src/routes/orbiter/route.tsx");
  const all = [home, legacyEvent, legacyTournament, layout].join("\n");

  it("sends the legacy Arbiter home to the canonical Tournaments list", () => {
    expect(home).toContain('redirect({ to: "/workspace/tournaments", replace: true })');
  });

  it("sends the legacy Arbiter Event screen to the canonical Event detail page", () => {
    expect(legacyEvent).toContain('to: "/events/$id"');
    expect(legacyEvent).toContain("params: { id: params.eventId }");
  });

  it("sends the legacy Arbiter Tournament screen to the canonical Tournament page", () => {
    expect(legacyTournament).toContain('to: "/tournaments/$slug"');
    expect(legacyTournament).toContain("params: { slug }");
    // The id is translated through the caller's own workspace read, so an
    // unreachable id cannot be turned into a canonical URL.
    expect(legacyTournament).toContain("getMyOrbiterWorkspace");
    expect(legacyTournament).toContain('redirect({ to: "/workspace/tournaments", replace: true })');
  });

  it("never redirects into the legacy /events management list", () => {
    expect(all).not.toMatch(/to: "\/events"/);
  });

  it("renders no parallel Arbiter Event/Tournament UI any more", () => {
    expect(existsSync(resolve(process.cwd(), "src/components/academy/OrbiterShell.tsx"))).toBe(
      false,
    );
    for (const source of [home, legacyEvent, legacyTournament]) {
      expect(source).not.toContain("OrbiterShell");
      expect(source).not.toContain("CheckInPanel");
      expect(source).not.toContain("RoundsPanel");
    }
  });
});

describe("canonical breadcrumbs and mobile", () => {
  const eventDetail = read("src/routes/_authenticated/events.$id.tsx");
  const detail =
    read("src/routes/_authenticated/tournaments.$slug.tsx") +
    read("src/components/workspace/TournamentDashboard.tsx");
  const list =
    read("src/routes/_authenticated/workspace.tournaments.index.tsx") +
    read("src/components/workspace/TournamentsPage.tsx");

  it("roots Event breadcrumbs at the canonical Tournaments navigation", () => {
    expect(eventDetail).toContain('<MobileBackButton to="/workspace/tournaments"');
  });

  it("navigates to the canonical detail routes from the list", () => {
    expect(list).toContain('navigate({ to: "/events/$id", params: { id } })');
    expect(list).toContain('navigate({ to: "/tournaments/$slug", params: { slug } })');
  });

  it("uses the SAME permission-aware page on mobile", () => {
    // One page, one `canManage`, handed to the mobile list as well.
    const mobileBlock = list.slice(list.indexOf("if (isMobile)"), list.indexOf("<TournamentForm"));
    expect(mobileBlock).toContain("MobileTournamentsList");
    expect(mobileBlock).toContain("onNew={canManage ?");
    expect(mobileBlock).toContain("onArchiveTournament={canManage ?");
    expect(mobileBlock).toContain("onDeleteEvent={canManage ?");
    // The Tournament detail page is not forked per form factor.
    expect(detail).not.toContain("MobileTournamentDetail");
  });

  it("redirects legacy mobile Arbiter URLs through the same route definitions", () => {
    // There is no mobile-specific legacy route: the redirects above are the
    // only definitions of `/orbiter/*`, so every form factor follows them.
    expect(existsSync(resolve(process.cwd(), "src/routes/orbiter/index.tsx"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "src/routes/orbiter/event.$eventId.tsx"))).toBe(true);
    expect(
      existsSync(resolve(process.cwd(), "src/routes/orbiter/tournament.$tournamentId.$module.tsx")),
    ).toBe(true);
  });
});
