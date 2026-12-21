// Phase 6 — permission validation on the move hot path.
//
// Two things are pinned here:
//   1. a permission MISS is now ONE database round trip, not four, and the
//      instance that served it is recorded so a miss can be explained instead
//      of guessed at;
//   2. nothing about the rules or the scoping changed to buy that: every
//      refusal still refuses, every revocation still clears immediately, and
//      no context is ever reusable across users, tournaments or games.
//
// No network, no database, no real token: the admin client and the token
// decryption are doubles, and the Supabase client passed in fails the test if
// the one-round-trip path ever falls back without being told to.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const rpc = vi.fn();
const fallbackFrom = vi.fn();

vi.mock("@/integrations/supabase/client.server", () => ({
  getSupabaseAdmin: () => ({ rpc }),
}));

vi.mock("@/services/lichess/lichess.server", () => ({
  decryptStoredValue: async (stored: string | null) => (stored ? "plaintext-token" : null),
  decryptStoredToken: async () => "plaintext-token",
}));

import {
  authorizePlayer,
  forgetAuthorizedPlayer,
  forgetPlayerAuthorizations,
  forgetTournamentAuthorizations,
  type AuthorizeContextMarks,
} from "@/services/online/boardGame.server";

const source = readFileSync("src/services/online/boardGame.server.ts", "utf8");
const migration = readFileSync(
  "db/migrations/20260882000000_online_move_authorization_rpc.sql",
  "utf8",
);

/** A complete, valid set of facts for one player in one tournament. */
function facts(overrides: Record<string, string | null> = {}) {
  return {
    integration_status: "linked",
    provider: "lichess",
    external_tournament_id: "ARENA123",
    external_tournament_type: "arena",
    participant_state: "joined",
    participant_external_tournament_id: "ARENA123",
    lichess_username: "player_one",
    lichess_user_id: "player_one",
    connection_status: "connected",
    scopes: "board:play tournament:write",
    access_token_encrypted: "v1.iv.payload",
    ...overrides,
  };
}

function ok(overrides: Record<string, string | null> = {}) {
  rpc.mockResolvedValueOnce({ data: [facts(overrides)], error: null });
}

/** A Supabase client that must never be touched while the RPC path works. */
const forbiddenSupabase = {
  from: (...args: unknown[]) => fallbackFrom(...args),
} as never;

let seq = 0;
const nextTournament = () => `tournament-${(seq += 1)}`;

beforeEach(() => {
  rpc.mockReset();
  fallbackFrom.mockReset();
});

describe("1-4. the miss is one round trip, the hit is none", () => {
  it("1. a first request on this instance is a cold miss served by one RPC", async () => {
    const tournamentId = nextTournament();
    ok();
    const marks: AuthorizeContextMarks = {};
    const player = await authorizePlayer(forbiddenSupabase, "user-a", tournamentId, marks);

    expect(player.boardAuthorized).toBe(true);
    expect(marks).toMatchObject({
      cached: false,
      missReason: "cold",
      dbRoundTrips: 1,
      dbPath: "single_rpc",
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(fallbackFrom).not.toHaveBeenCalled();
  });

  it("2. the RPC is called with the verified profile and the tournament only", async () => {
    const tournamentId = nextTournament();
    ok();
    await authorizePlayer(forbiddenSupabase, "user-a", tournamentId);
    expect(rpc).toHaveBeenCalledWith("authorize_online_player", {
      p_profile_id: "user-a",
      p_tournament_id: tournamentId,
    });
  });

  it("3. the next move reuses the context and touches the database not at all", async () => {
    const tournamentId = nextTournament();
    ok();
    await authorizePlayer(forbiddenSupabase, "user-a", tournamentId);
    const marks: AuthorizeContextMarks = {};
    await authorizePlayer(forbiddenSupabase, "user-a", tournamentId, marks);

    expect(marks).toMatchObject({ cached: true, missReason: "none", dbRoundTrips: 0 });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("4. falls back to the separate reads when the function is not deployed yet", async () => {
    const tournamentId = nextTournament();
    rpc.mockResolvedValueOnce({ data: null, error: { message: "function does not exist" } });
    const supabase = {
      from: (table: string) => {
        fallbackFrom(table);
        const row =
          table === "online_tournament_integrations"
            ? {
                status: "linked",
                provider: "lichess",
                external_tournament_id: "ARENA123",
                external_tournament_type: "arena",
              }
            : table === "online_tournament_participants"
              ? { state: "joined", external_tournament_id: "ARENA123" }
              : {
                  lichess_username: "player_one",
                  lichess_user_id: "player_one",
                  connection_status: "connected",
                  scopes: "board:play",
                };
        const chain = {
          select: () => chain,
          eq: () => chain,
          neq: () => chain,
          maybeSingle: async () => ({ data: row, error: null }),
        };
        return chain;
      },
    } as never;

    const marks: AuthorizeContextMarks = {};
    const player = await authorizePlayer(supabase, "user-fallback", tournamentId, marks);
    expect(player.lichessUsername).toBe("player_one");
    expect(marks).toMatchObject({ dbPath: "separate_reads", dbRoundTrips: 4 });
  });
});

describe("5-8. isolation: a context is never reusable by anyone else", () => {
  it("5. another player in the same tournament gets their own check", async () => {
    const tournamentId = nextTournament();
    ok();
    await authorizePlayer(forbiddenSupabase, "user-a", tournamentId);
    ok({ lichess_username: "player_two", lichess_user_id: "player_two" });
    const other = await authorizePlayer(forbiddenSupabase, "user-b", tournamentId);

    expect(other.lichessUsername).toBe("player_two");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("6. the same player in another tournament gets their own check", async () => {
    ok();
    await authorizePlayer(forbiddenSupabase, "user-a", nextTournament());
    ok({ external_tournament_id: "SWISS9", participant_external_tournament_id: "SWISS9" });
    const second = await authorizePlayer(forbiddenSupabase, "user-a", nextTournament());

    expect(second.externalTournamentId).toBe("SWISS9");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("7. the cache key is the authenticated user and the tournament, nothing else", () => {
    expect(source).toContain("const cacheKey = `${userId}:${tournamentId}`");
  });

  it("8. game ownership stays scoped to player, external tournament and game", () => {
    expect(source).toContain("`${player.lichessUserId}:${player.externalTournamentId}:${gameId}`");
  });
});

describe("9-12. every revocation clears the saving immediately", () => {
  it("9. withdrawal forces a fresh check on the very next move", async () => {
    const tournamentId = nextTournament();
    ok();
    await authorizePlayer(forbiddenSupabase, "user-a", tournamentId);
    forgetAuthorizedPlayer("user-a", tournamentId);
    ok();
    const marks: AuthorizeContextMarks = {};
    await authorizePlayer(forbiddenSupabase, "user-a", tournamentId, marks);
    expect(marks.cached).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("10. participant access removed is refused on the re-read", async () => {
    const tournamentId = nextTournament();
    ok();
    await authorizePlayer(forbiddenSupabase, "user-a", tournamentId);
    forgetAuthorizedPlayer("user-a", tournamentId);
    ok({ participant_state: "withdrawn" });
    await expect(authorizePlayer(forbiddenSupabase, "user-a", tournamentId)).rejects.toThrow();
  });

  it("11. a changed Lichess authorization clears the player everywhere", async () => {
    const one = nextTournament();
    const two = nextTournament();
    ok();
    await authorizePlayer(forbiddenSupabase, "user-c", one);
    ok();
    await authorizePlayer(forbiddenSupabase, "user-c", two);
    forgetPlayerAuthorizations("user-c");

    ok({ connection_status: "disconnected" });
    await expect(authorizePlayer(forbiddenSupabase, "user-c", one)).rejects.toThrow();
    ok({ connection_status: "disconnected" });
    await expect(authorizePlayer(forbiddenSupabase, "user-c", two)).rejects.toThrow();
  });

  it("12. a detached or recreated tournament clears every player of it", async () => {
    const tournamentId = nextTournament();
    ok();
    await authorizePlayer(forbiddenSupabase, "user-a", tournamentId);
    ok({ lichess_username: "player_two" });
    await authorizePlayer(forbiddenSupabase, "user-b", tournamentId);
    forgetTournamentAuthorizations(tournamentId);

    // Recreated with a different external tournament: the stale participation
    // row no longer matches and both players are refused.
    ok({ external_tournament_id: "ARENA_NEW" });
    await expect(authorizePlayer(forbiddenSupabase, "user-a", tournamentId)).rejects.toThrow();
    ok({ external_tournament_id: "ARENA_NEW" });
    await expect(authorizePlayer(forbiddenSupabase, "user-b", tournamentId)).rejects.toThrow();
  });
});

describe("13-16. the rules and the token are unchanged", () => {
  it("13. an unlinked or detached integration is refused", async () => {
    ok({ integration_status: "draft" });
    await expect(authorizePlayer(forbiddenSupabase, "user-a", nextTournament())).rejects.toThrow();
    expect(migration).toContain("i.status <> 'detached'");
  });

  it("14. a player with no board permission is not board-authorized", async () => {
    ok({ scopes: "tournament:write" });
    const player = await authorizePlayer(forbiddenSupabase, "user-a", nextTournament());
    expect(player.boardAuthorized).toBe(false);
  });

  it("15. the decision rules still live in application code, not in SQL", () => {
    for (const rule of [
      'facts.integrationStatus !== "linked"',
      'facts.participantState !== "joined"',
      'facts.connectionStatus !== "connected"',
    ]) {
      expect(source).toContain(rule);
    }
    expect(migration).not.toMatch(/raise exception/i);
  });

  it("16. no browser can call the function and no plaintext token exists in the database", () => {
    expect(migration).toContain(
      "revoke all on function public.authorize_online_player(uuid, uuid) from authenticated",
    );
    expect(migration).toContain(
      "revoke all on function public.authorize_online_player(uuid, uuid) from anon",
    );
    expect(migration).toContain("to service_role");
    expect(migration).not.toContain(
      "grant execute on function public.authorize_online_player(uuid, uuid) to authenticated",
    );
    // Only the ciphertext is selected; the key never leaves the server process.
    expect(migration).toContain("a.access_token_encrypted::text");
    expect(source).toContain("decryptStoredValue");
  });
});
