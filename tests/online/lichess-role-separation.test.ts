/**
 * Phase 5 bug fix — organizer / participant Lichess role separation.
 *
 * The participant was seeing the ORGANIZER provisioning state ("Authorize
 * ChessManager to create tournaments") because the provisioning card's
 * visibility came from a workspace-wide role flag in the browser, while the
 * provisioning server functions only relied on RLS for their writes.
 *
 * These tests pin the correction: provisioning (read, create, unlink,
 * readiness) is gated server-side on `can_write_tournament`; participation
 * (connect, permission, join, withdraw) stays a self-scoped player capability.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  LICHESS_PLAY_SCOPES,
  LICHESS_PLAY_WITH_TEAM_SCOPES,
  LOBBY_DESCRIPTIONS,
  LOBBY_MESSAGES,
  PERMISSION_SECTION,
  playScopeParam,
  resolveLobbyState,
} from "@/lib/online/participation";
import { PROVISIONING_MESSAGES } from "@/lib/lichess/provisioning";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

const role = read("src/services/online/tournamentRole.ts");
const provisioningFns = read("src/services/online/onlineProvisioning.functions.ts");
const lobbyFns = read("src/services/online/onlineLobby.functions.ts");
const provisioningCard = read("src/components/online/LichessProvisioningCard.tsx");
const readinessCard = read("src/components/online/OnlineReadinessCard.tsx");
const accessCard = read("src/components/online/ParticipantAccessCard.tsx");
const lobbyComponent = read("src/components/online/OnlineTournamentLobby.tsx");
const lobbyRoute = read("src/routes/_authenticated/tournaments_.$slug.lobby.tsx");
const tournamentPage =
  read("src/routes/_authenticated/tournaments.$slug.tsx") +
  read("src/components/workspace/TournamentDashboard.tsx");

describe("server-side role resolution", () => {
  it("asks the database, not the browser, whether the caller may manage", () => {
    expect(role).toContain("can_write_tournament");
    expect(role).toContain("callerCanManageTournament");
  });
});

describe("1. organizer sees provisioning authorization", () => {
  it("returns the real provisioning view with canManage true for a manager", () => {
    expect(provisioningFns).toContain("canManage: true");
    expect(provisioningFns).toContain("authorizationComplete: authorized");
  });

  it("keeps the organizer scope wording untouched", () => {
    expect(PROVISIONING_MESSAGES.needsAuthorization).toContain("create tournaments");
  });
});

describe("2. participant does NOT see provisioning authorization", () => {
  it("returns a blank provisioning view to a non-manager", () => {
    expect(provisioningFns).toContain("hiddenProvisioningView");
    expect(provisioningFns).toMatch(/if \(!canManage\) return hiddenProvisioningView/);
  });

  it("hides the card unless the server says the caller may manage", () => {
    expect(provisioningCard).toContain("!view.canManage");
  });

  it("hides organizer readiness and participant administration from players", () => {
    expect(lobbyFns).toContain("Only the tournament organizer can see online readiness.");
    expect(readinessCard).toContain("query.isError");
    expect(accessCard).toContain("query.isError");
  });
});

describe("3. participant cannot call create-Lichess-tournament", () => {
  it("guards create and unlink with the manage check before any work", () => {
    const guards = provisioningFns.match(/callerCanManageTournament\(context\.supabase/g) ?? [];
    expect(guards.length).toBeGreaterThanOrEqual(3);
    expect(provisioningFns).toContain("PROVISIONING_MESSAGES.notManager");
    expect(PROVISIONING_MESSAGES.notManager).toContain("organizer");
  });
});

describe("4. participant sees the online lobby", () => {
  it("keeps the lobby route and its five sections player-facing", () => {
    expect(lobbyRoute).toContain("OnlineTournamentLobby");
    expect(tournamentPage).toContain("Open online lobby");
    for (const label of ["Lichess account", "Tournament eligibility", "Tournament"]) {
      expect(lobbyComponent).toContain(label);
    }
    // The permission section renders from shared copy, so the label and its
    // Authorize control cannot drift from the state machine.
    expect(lobbyComponent).toContain("PERMISSION_SECTION.label");
    expect(PERMISSION_SECTION.label).toBe("Permission to join");
  });

  it("never imports an organizer provisioning control into the lobby", () => {
    expect(lobbyComponent).not.toContain("LichessProvisioningCard");
    expect(lobbyComponent).not.toContain("createLichessTournament");
    expect(lobbyRoute).not.toContain("LichessProvisioningCard");
  });
});

describe("5. participation authorization only when required", () => {
  const base = {
    externalLinked: true,
    format: "arena" as const,
    phase: "created" as const,
    connected: true,
    eligible: true,
    participant: "not_joined" as const,
  };

  it("asks for permission only when the play grant is missing", () => {
    expect(resolveLobbyState({ ...base, playAuthorized: false }).action).toBe("authorize");
    expect(resolveLobbyState({ ...base, playAuthorized: true }).action).toBe("join");
  });

  it("uses participation wording, never tournament-creation wording", () => {
    expect(LOBBY_DESCRIPTIONS.permission_required).toBe(
      "Allow ChessManager to join tournaments on your Lichess account.",
    );

    expect(LOBBY_DESCRIPTIONS.permission_required).not.toContain("create");
    expect(LOBBY_MESSAGES.notAuthorized).not.toContain("create");
  });
});

describe("6. Arena participant never requests team permission", () => {
  it("requests tournament:write only for Arena", () => {
    expect(playScopeParam("arena")).toBe("tournament:write");
    expect(playScopeParam("arena", { needsTeamGrant: true })).toBe("tournament:write");
    expect(LICHESS_PLAY_SCOPES).not.toContain("team:write");
  });

  it("adds team:write only for a Swiss player who still needs the team", () => {
    expect(playScopeParam("swiss")).toBe("tournament:write");
    expect(playScopeParam("swiss", { needsTeamGrant: true })).toBe("team:write tournament:write");
    expect(LICHESS_PLAY_WITH_TEAM_SCOPES).toContain("tournament:write");
  });

  it("never asks a player for the organizer's challenge/tournament creation scope set", () => {
    expect(lobbyFns).not.toContain("LICHESS_ORGANIZER_SCOPE_PARAM");
  });
});

describe("7. organizer functionality unchanged", () => {
  it("keeps create, unlink and reuse behaviour in place", () => {
    for (const marker of [
      "createLichessTournament",
      "unlinkLichessTournament",
      "decideProvisioning",
      "hasOrganizerScope",
    ]) {
      expect(provisioningFns).toContain(marker);
    }
    expect(provisioningCard).toContain("PROVISIONING_LABELS.create");
    expect(provisioningCard).toContain("PROVISIONING_LABELS.unlink");
  });
});

describe("8. cross-academy participant access unchanged", () => {
  it("keeps the participant access model and its organizer control", () => {
    expect(tournamentPage).toContain("ParticipantAccessCard");
    expect(accessCard).toContain("grantTournamentParticipantAccess");
    expect(accessCard).toContain("revokeTournamentParticipantAccess");
  });
});

describe("9. offline tournaments unchanged", () => {
  it("renders nothing online for an offline tournament", () => {
    expect(tournamentPage).toContain('tournament.mode === "online"');
    expect(provisioningFns).toContain("PROVISIONING_MESSAGES.offline");
  });
});
