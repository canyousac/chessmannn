// Phase 6 — post-fix verification of the authorization cache.
//
// The cache is a latency saving on checks that just succeeded. These tests pin
// that it is scoped to one player in one tournament, that every event able to
// end the right to play clears it at the moment it happens, and that the
// underlying checks were not weakened to gain the saving.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

const boardAuthz = read("src/services/online/boardGame.server.ts");
const lobbyFns = read("src/services/online/onlineLobby.functions.ts");
const accessFns = read("src/services/online/participantAccess.functions.ts");
const provisioningFns = read("src/services/online/onlineProvisioning.functions.ts");
const lichessServer = read("src/services/lichess/lichess.server.ts");

describe("cache scope", () => {
  it("is keyed by the authenticated player and the tournament", () => {
    expect(boardAuthz).toContain("const cacheKey = `${userId}:${tournamentId}`");
    // The browser supplies neither side of that key beyond the tournament id,
    // and the user id comes from the verified session.
    expect(boardAuthz).toContain("userId: string,\n  tournamentId: string,");
  });

  it("scopes verified game ownership by player, external tournament and game", () => {
    expect(boardAuthz).toContain(
      "`${player.lichessUserId}:${player.externalTournamentId}:${gameId}`",
    );
  });

  it("cannot be reused across players, tournaments or games", () => {
    // Nothing looks up a context by tournament alone, or a game by id alone.
    expect(boardAuthz).not.toContain("contexts.get(tournamentId)");
    expect(boardAuthz).not.toContain("verified.get(gameId)");
  });
});

describe("cache invalidation", () => {
  it("offers player, player-wide and tournament-wide invalidation", () => {
    expect(boardAuthz).toContain("export function forgetAuthorizedPlayer(");
    expect(boardAuthz).toContain("export function forgetPlayerAuthorizations(");
    expect(boardAuthz).toContain("export function forgetTournamentAuthorizations(");
  });

  it("drops the game-ownership entries together with the context", () => {
    expect(boardAuthz).toContain("dropVerifiedFor(cached.player)");
  });

  it("clears on the player's own withdrawal and on every fresh join outcome", () => {
    const occurrences = lobbyFns.split("forgetAuthorizedPlayer(context.userId").length - 1;
    // Withdrawal, a newly confirmed join, and the "Lichess says you're already
    // in" reconciliation — each changes participation, so each drops the cache.
    expect(occurrences).toBe(3);
  });

  it("clears when an organizer revokes participant access", () => {
    expect(accessFns).toContain("forgetAuthorizedPlayer(data.profileId, data.tournamentId)");
  });

  it("clears for everyone when the external tournament is detached or relinked", () => {
    expect(provisioningFns).toContain("forgetTournamentAuthorizations(data.tournamentId)");
  });

  it("clears when the Lichess authorization must be granted again", () => {
    expect(lichessServer).toContain("forgetPlayerAuthorizations(profileId)");
  });
});

describe("checks not weakened", () => {
  it("still requires a linked, non-detached Lichess integration", () => {
    expect(boardAuthz).toContain('facts.integrationStatus !== "linked"');
    expect(boardAuthz).toContain('.neq("status", "detached")');
  });

  it("still requires participation in the currently linked external tournament", () => {
    expect(boardAuthz).toContain(
      "facts.participantExternalTournamentId !== facts.externalTournamentId",
    );
    expect(boardAuthz).toContain('facts.participantState !== "joined"');
  });

  it("still requires a connected account, board scope and a decryptable token", () => {
    expect(boardAuthz).toContain('facts.connectionStatus !== "connected"');
    expect(boardAuthz).toContain("hasBoardScope(facts.scopes)");
    expect(boardAuthz).toContain("if (!facts.accessToken) throw serverError");
  });

  it("still proves game ownership against Lichess before accepting a game id", () => {
    expect(boardAuthz).toContain("const game = await findTournamentGame(player)");
    expect(boardAuthz).toContain("if (!game || game.gameId !== gameId) throw serverError");
  });

  // One minute: the same bound as the sign-in window, and far below the life
  // of the token itself. Withdrawal, revocation and detachment still clear the
  // entry immediately rather than waiting for it to lapse.
  it("keeps the cache window short", () => {
    const match = boardAuthz.match(/const CONTEXT_TTL_MS = ([\d_]+)/);
    expect(match).not.toBeNull();
    expect(Number(match![1]!.replace(/_/g, ""))).toBeLessThanOrEqual(60_000);
  });
});
