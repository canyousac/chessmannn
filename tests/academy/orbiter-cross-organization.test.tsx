// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  assignedEventAccess,
  assignedTournamentAccess,
  liveCrossOrgGrants,
  matchesOwnership,
  type AssignmentInfo,
  type CrossOrgGrantRow,
} from "@/services/academy/cross-org-assignments";
import {
  canManageEvent,
  canManageStructure,
  canManageTournament,
  canOpenEvent,
  tournamentPermissions,
  type WorkspaceAccessView,
} from "@/services/academy/workspace-capabilities";
import { decideOperationAccess } from "@/services/academy/operation-authorization";
import { OrbiterBadge, assignmentMeta } from "@/components/tournaments/TournamentsBrowser";

const NOW = new Date("2026-10-10T12:00:00Z");
const HOME = "org-a";
const HOST = "org-b";
const OTHER = "org-x";
const names = new Map([[HOST, "Player B Academy"]]);

function grant(over: Partial<CrossOrgGrantRow> = {}): CrossOrgGrantRow {
  return {
    organization_id: HOST,
    tournament_id: null,
    event_id: "event-c",
    status: "active",
    expires_at: null,
    orbiter_permissions: [{ permission: "players" }, { permission: "rounds" }],
    ...over,
  };
}

const tournaments = [
  { id: "own-1", organization_id: HOME, event_id: null },
  { id: "c-1", organization_id: HOST, event_id: "event-c" },
  { id: "c-2", organization_id: HOST, event_id: "event-c" },
  { id: "d-1", organization_id: HOST, event_id: "event-d" },
  { id: "d-2", organization_id: HOST, event_id: "event-d" },
  { id: "x-1", organization_id: OTHER, event_id: null },
];

describe("cross-organization grants", () => {
  it("ignores grants in the home organization (own records stay owned)", () => {
    const grants = liveCrossOrgGrants([grant({ organization_id: HOME })], HOME, NOW);
    expect(grants).toEqual([]);
  });

  it("an event grant exposes the event and every tournament in it", () => {
    const grants = liveCrossOrgGrants([grant()], HOME, NOW);
    const access = assignedTournamentAccess(grants, tournaments, names, NOW);
    expect([...access.keys()].sort()).toEqual(["c-1", "c-2"]);
    const events = assignedEventAccess(grants, [{ id: "event-c", organization_id: HOST }], names);
    expect(events.get("event-c")?.hostName).toBe("Player B Academy");
  });

  it("a tournament-only grant exposes neither siblings nor the parent event", () => {
    const grants = liveCrossOrgGrants([grant({ event_id: null, tournament_id: "d-1" })], HOME, NOW);
    const access = assignedTournamentAccess(grants, tournaments, names, NOW);
    expect([...access.keys()]).toEqual(["d-1"]);
    const events = assignedEventAccess(grants, [{ id: "event-d", organization_id: HOST }], names);
    expect(events.size).toBe(0);
  });

  it("unrelated organizations stay hidden", () => {
    const grants = liveCrossOrgGrants([grant()], HOME, NOW);
    const access = assignedTournamentAccess(grants, tournaments, names, NOW);
    expect(access.has("x-1")).toBe(false);
    expect(access.has("own-1")).toBe(false);
  });

  it("expired, revoked and permissionless grants stop granting access", () => {
    const rows = [
      grant({ status: "revoked" }),
      grant({ expires_at: "2026-10-01T00:00:00Z" }),
      grant({ orbiter_permissions: [] }),
    ];
    expect(liveCrossOrgGrants(rows, HOME, NOW)).toEqual([]);
  });

  it("merges permissions from an event grant and a direct grant", () => {
    const grants = liveCrossOrgGrants(
      [
        grant(),
        grant({
          event_id: null,
          tournament_id: "c-1",
          orbiter_permissions: [{ permission: "results" }],
        }),
      ],
      HOME,
      NOW,
    );
    const access = assignedTournamentAccess(grants, tournaments, names, NOW);
    expect(access.get("c-1")?.permissions.sort()).toEqual(["players", "results", "rounds"]);
    expect(access.get("c-2")?.permissions.sort()).toEqual(["players", "rounds"]);
  });
});

describe("ownership filter", () => {
  const assignment: AssignmentInfo = {
    hostOrganizationId: HOST,
    hostName: "Player B Academy",
    permissions: ["players"],
  };
  const rows = [{ id: "own" }, { id: "assigned", assignment }];
  it("All / My tournaments / Assigned to me", () => {
    expect(rows.filter((r) => matchesOwnership(r, "all")).map((r) => r.id)).toEqual([
      "own",
      "assigned",
    ]);
    expect(rows.filter((r) => matchesOwnership(r, "mine")).map((r) => r.id)).toEqual(["own"]);
    expect(rows.filter((r) => matchesOwnership(r, "assigned")).map((r) => r.id)).toEqual([
      "assigned",
    ]);
  });

  it("renders the Arbiter badge and host organization name", () => {
    render(<OrbiterBadge assignment={assignment} />);
    expect(screen.getByTestId("orbiter-badge").textContent).toBe("Arbiter");
    expect(assignmentMeta(assignment)).toBe("Host: Player B Academy \u00b7 Players");
  });
});

describe("restricted actions", () => {
  const ownerWithAssignment: WorkspaceAccessView = {
    role: "owner",
    tournaments: [],
    eventIds: [],
    assignedTournaments: [{ id: "c-1", slug: "c-1", eventId: "event-c", permissions: ["players"] }],
    assignedEventIds: ["event-c"],
  };

  it("owners keep full control of their own records", () => {
    expect(canManageStructure(ownerWithAssignment)).toBe(true);
    expect(canManageTournament(ownerWithAssignment, { slug: "own-1" })).toBe(true);
    expect(tournamentPermissions(ownerWithAssignment, { slug: "own-1" })).toBeNull();
    expect(canManageEvent(ownerWithAssignment, "own-event")).toBe(true);
  });

  it("assigned records hide structural controls and use the granted permissions", () => {
    expect(canManageTournament(ownerWithAssignment, { slug: "c-1" })).toBe(false);
    expect(canManageEvent(ownerWithAssignment, "event-c")).toBe(false);
    expect(tournamentPermissions(ownerWithAssignment, { id: "c-1" })).toEqual(["players"]);
    expect(canOpenEvent(ownerWithAssignment, "event-c")).toBe(true);
  });

  it("the server judges the caller by their orbiter role in the host organization", () => {
    const denied = decideOperationAccess(
      {
        role: "orbiter",
        memberStatus: "active",
        access: { status: "active", expiresAt: null, permissions: ["players"] },
        operation: "rounds.delete",
      },
      NOW,
    );
    expect(denied.allowed).toBe(false);
    const expired = decideOperationAccess(
      {
        role: "orbiter",
        memberStatus: "active",
        access: { status: "active", expiresAt: "2026-10-01T00:00:00Z", permissions: ["rounds"] },
        operation: "rounds.delete",
      },
      NOW,
    );
    expect(expired.allowed).toBe(false);
  });
});
