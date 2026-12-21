/**
 * Online Tournaments, Phase 5 — participation-permission sequencing fix.
 *
 * Real-world verification uncovered a deadlock: the lobby answered "not ready"
 * whenever no external Lichess tournament was linked, which hid the permission
 * step behind the organizer's provisioning. The player could therefore never
 * grant `tournament:write` before the Arena existed, while the organizer
 * wanted permissions in place first.
 *
 * Participation permission is an authorization on the player's OWN Lichess
 * account (https://lichess-org.github.io/api/ — POST /api/tournament/{id}/join
 * needs `tournament:write`) and needs no external tournament id. These tests
 * pin that the account → eligibility → permission chain runs first, that only
 * the join step waits for the organizer, and that nothing about the organizer
 * flow, the Swiss team grant or the participant-access model moved with it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  LICHESS_PLAY_SCOPE_PARAM,
  LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM,
  PERMISSION_SECTION,
  TOURNAMENT_SECTION_WAITING,
  playScopeParam,
  resolveLobbyState,
  type LobbyInput,
} from "@/lib/online/participation";
import {
  LICHESS_ORGANIZER_SCOPE_PARAM,
  LICHESS_SWISS_LEADER_SCOPE,
} from "@/lib/lichess/provisioning";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const functions = read("src/services/online/onlineLobby.functions.ts");
const lobbyUi = read("src/components/online/OnlineTournamentLobby.tsx");
const provisioning = read("src/services/online/onlineProvisioning.functions.ts");
const accessMigration = read("db/migrations/20260881000000_tournament_participants.sql");

/** A player with everything of their own in place, before the organizer acts. */
const unopened: LobbyInput = {
  externalLinked: false,
  format: "arena",
  phase: "unknown",
  connected: true,
  eligible: true,
  playAuthorized: false,
  participant: "not_joined",
};

/* -------------------------------------------------------------------------- */

describe("Phase 5 — permission before the external tournament exists", () => {
  it("1. offers participation authorization with no external tournament linked", () => {
    expect(resolveLobbyState(unopened)).toEqual({
      state: "permission_required",
      action: "authorize",
    });
  });

  it("1b. still walks connection and eligibility first, unopened tournament or not", () => {
    expect(resolveLobbyState({ ...unopened, connected: false })).toEqual({
      state: "lichess_required",
      action: "connect",
    });
    expect(resolveLobbyState({ ...unopened, eligible: false })).toEqual({
      state: "eligibility_required",
      action: "eligibility",
    });
  });

  it("8. authorization completion moves the player out of the permission state", () => {
    expect(resolveLobbyState({ ...unopened, playAuthorized: true })).toEqual({
      state: "not_ready",
      action: "none",
    });
    // …and the moment the organizer opens it, the same player may join.
    expect(
      resolveLobbyState({
        ...unopened,
        playAuthorized: true,
        externalLinked: true,
        phase: "created",
      }),
    ).toEqual({ state: "ready_to_join", action: "join" });
  });

  it("does not require an external tournament id to start the authorization", () => {
    // The handler resolves the tournament for its FORMAT only; unlike join and
    // withdraw it has no `!tournament.externalId` guard.
    const start = functions.slice(
      functions.indexOf("export const startOnlinePlayAuthorization"),
      functions.indexOf("export const joinOnlineTournament"),
    );
    expect(start).toContain("playScopeParam(tournament.format");
    expect(start).not.toContain("externalId");
    // Joining still does require it.
    expect(functions).toContain("if (!tournament.online || !tournament.externalId)");
  });

  it("keeps the Tournament section honest while the organizer hasn't opened it", () => {
    expect(TOURNAMENT_SECTION_WAITING).toContain("Waiting for the organizer");
    expect(lobbyUi).toContain("TOURNAMENT_SECTION_WAITING");
    expect(PERMISSION_SECTION.action).toBe("Authorize");
    expect(lobbyUi).toContain("PERMISSION_SECTION.action");
  });
});

/* -------------------------------------------------------------------------- */

describe("Phase 5 — scopes stay minimal and separate", () => {
  it("2. Arena participation asks for tournament:write and nothing else", () => {
    expect(playScopeParam("arena")).toBe("tournament:write");
    expect(playScopeParam("arena")).not.toContain("team:write");
    expect(playScopeParam("arena", { needsTeamGrant: true })).toBe(LICHESS_PLAY_SCOPE_PARAM);
  });

  it("6. the organizer grant is untouched by this fix", () => {
    expect(LICHESS_ORGANIZER_SCOPE_PARAM).toBe("tournament:write");
    expect(provisioning).toContain("hasOrganizerScope");
    expect(provisioning).not.toContain("playScopeParam");
  });

  it("7. the Swiss team grant remains its own, separate authorization", () => {
    expect(LICHESS_SWISS_LEADER_SCOPE).toBe("team:lead");
    expect(LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM).toBe("team:write tournament:write");
    // Only a Swiss player who still needs eligibility is asked for both.
    expect(playScopeParam("swiss")).toBe("tournament:write");
    expect(playScopeParam("swiss", { needsTeamGrant: true })).toBe(
      LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM,
    );
    expect(functions).toContain('tournament.format === "swiss" && !eligibility.eligible');
  });
});

/* -------------------------------------------------------------------------- */

describe("Phase 5 — security of the permission action", () => {
  it("4. an unauthenticated caller cannot start the flow", () => {
    const start = functions.slice(functions.indexOf("export const startOnlinePlayAuthorization"));
    expect(start).toContain(".middleware([requireSupabaseAuth])");
  });

  it("5. the authorization is bound to the caller's own account only", () => {
    const start = functions.slice(
      functions.indexOf("export const startOnlinePlayAuthorization"),
      functions.indexOf("export const joinOnlineTournament"),
    );
    expect(start).toContain("profileId: context.userId");
    // No caller-supplied identity anywhere in the lobby surface.
    expect(functions).not.toMatch(/input\.(profileId|lichessUser|lichessUsername|username)/);
    expect(functions).toContain("A tournament is required.");
  });

  it("3. a participant sees no organizer provisioning control", () => {
    // The lobby never imports or renders provisioning.
    expect(lobbyUi).not.toContain("Provisioning");
    expect(lobbyUi).not.toContain("onlineProvisioning");
    // And the organizer view is server-gated by manage capability.
    expect(provisioning).toContain("canManage");
    expect(provisioning).toContain("hiddenProvisioningView");
  });

  it("3b. the participant cannot create a Lichess tournament from the lobby", () => {
    expect(functions).not.toContain("createArena");
    expect(functions).not.toContain("createSwiss");
    expect(lobbyUi).not.toContain("lichess.org");
  });

  it("no token ever reaches the browser", () => {
    expect(lobbyUi).not.toContain("access_token");
    expect(lobbyUi).not.toContain("decryptStoredToken");
    expect(functions).toContain('await import("@/services/lichess/lichess.server")');
  });

  it("9. the participant-access model is unchanged by this fix", () => {
    expect(accessMigration).toContain("public.is_tournament_participant");
    expect(accessMigration).toContain("unique (tournament_id, profile_id)");
    // Still service-role writes only: the lobby never touches the access table.
    expect(functions).not.toMatch(/from\("tournament_participants"\)/);
  });
});
