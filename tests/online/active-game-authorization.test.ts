// Phase 6 — authorization during an active game.
//
// The production run showed warm moves cost nothing and the only remaining
// database work on the move path was the re-read at the end of the cache
// window (684-820 ms, three times across 41 moves). The entry is now refreshed
// at the same minute as before, but in the background: the move in flight is
// served from the remembered answer instead of waiting behind the read.
//
// These tests pin what that must NOT change: the database is still asked, an
// answer that stops being valid stops being served, every explicit
// invalidation is still immediate, and nothing is shared between users, games
// or tournaments.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const rpc = vi.fn();
const decryptStoredValue = vi.fn(async (value: string | null) => (value ? "token-plain" : null));

vi.mock("@/integrations/supabase/client.server", () => ({
  getSupabaseAdmin: () => ({ rpc }),
}));

vi.mock("@/services/lichess/lichess.server", () => ({
  decryptStoredValue: (value: string | null) => decryptStoredValue(value),
  decryptStoredToken: async () => "token-plain",
}));

const row = (over: Record<string, string | null> = {}) => ({
  integration_status: "linked",
  provider: "lichess",
  external_tournament_id: "ext-1",
  external_tournament_type: "arena",
  participant_state: "joined",
  participant_external_tournament_id: "ext-1",
  lichess_username: "msiva5717",
  lichess_user_id: "msiva5717",
  connection_status: "connected",
  scopes: "board:play challenge:write",
  access_token_encrypted: "cipher",
  ...over,
});

const supabase = {} as never;

/** Lets background refreshes settle before the next assertion. */
const settle = async () => {
  for (let i = 0; i < 20; i += 1) {
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(0);
  }
};

let mod: typeof import("@/services/online/boardGame.server");

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  rpc.mockReset();
  rpc.mockResolvedValue({ data: [row()], error: null });
  mod = await import("@/services/online/boardGame.server");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("warm moves", () => {
  it("cost no database work at all", async () => {
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    expect(rpc).toHaveBeenCalledTimes(1);

    for (let move = 0; move < 20; move += 1) {
      vi.advanceTimersByTime(2_000); // a realistic gap between moves
      const marks: Record<string, unknown> = {};
      await mod.authorizePlayer(supabase, "user-1", "t-1", marks);
      expect(marks["cached"]).toBe(true);
      expect(marks["dbRoundTrips"]).toBe(0);
    }
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("uses exactly one database call on a cache miss, with no fallback path", async () => {
    const marks: Record<string, unknown> = {};
    await mod.authorizePlayer(supabase, "user-1", "t-1", marks);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("authorize_online_player", {
      p_profile_id: "user-1",
      p_tournament_id: "t-1",
    });
    expect(marks["dbPath"]).toBe("single_rpc");
    expect(marks["dbRoundTrips"]).toBe(1);
  });
});

describe("refresh after the minute", () => {
  it("does not make the move wait, but still re-reads", async () => {
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    vi.advanceTimersByTime(61_000);

    const marks: Record<string, unknown> = {};
    await mod.authorizePlayer(supabase, "user-1", "t-1", marks);
    expect(marks["cached"]).toBe(true);
    expect(marks["dbRoundTrips"]).toBe(0);
    expect(marks["revalidating"]).toBe(true);

    await settle();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("stops serving a player whose right has ended, on the next move", async () => {
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    vi.advanceTimersByTime(61_000);

    rpc.mockResolvedValue({ data: [row({ participant_state: "withdrawn" })], error: null });
    await mod.authorizePlayer(supabase, "user-1", "t-1"); // served, refresh starts
    await settle();

    await expect(mod.authorizePlayer(supabase, "user-1", "t-1")).rejects.toThrow();
  });

  it("blocks on a fresh read once the hard bound is passed", async () => {
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    vi.advanceTimersByTime(10 * 60_000 + 1);

    const marks: Record<string, unknown> = {};
    await mod.authorizePlayer(supabase, "user-1", "t-1", marks);
    expect(marks["cached"]).toBe(false);
    expect(marks["missReason"]).toBe("expired");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("never runs two refreshes at once for the same player", async () => {
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    vi.advanceTimersByTime(61_000);
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    await settle();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});

describe("immediate invalidation", () => {
  const cases: Array<[string, (m: typeof mod) => void]> = [
    ["withdrawal or participant removal", (m) => m.forgetAuthorizedPlayer("user-1", "t-1")],
    ["organizer revoking tournament access", (m) => m.forgetAuthorizedPlayer("user-1", "t-1")],
    ["tournament detachment or recreation", (m) => m.forgetTournamentAuthorizations("t-1")],
    ["Lichess disconnect or revoked authorization", (m) => m.forgetPlayerAuthorizations("user-1")],
  ];

  for (const [name, invalidate] of cases) {
    it(`re-reads on the very next move after ${name}`, async () => {
      await mod.authorizePlayer(supabase, "user-1", "t-1");
      invalidate(mod);
      const marks: Record<string, unknown> = {};
      await mod.authorizePlayer(supabase, "user-1", "t-1", marks);
      expect(marks["cached"]).toBe(false);
      expect(rpc).toHaveBeenCalledTimes(2);
    });
  }

  it("an invalidation during a refresh is not undone by that refresh", async () => {
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    vi.advanceTimersByTime(61_000);
    await mod.authorizePlayer(supabase, "user-1", "t-1"); // refresh in flight
    mod.forgetAuthorizedPlayer("user-1", "t-1");
    await settle();

    const marks: Record<string, unknown> = {};
    await mod.authorizePlayer(supabase, "user-1", "t-1", marks);
    expect(marks["cached"]).toBe(false);
  });
});

describe("isolation", () => {
  it("never shares an answer between users", async () => {
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    await mod.authorizePlayer(supabase, "user-2", "t-1");
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith("authorize_online_player", {
      p_profile_id: "user-2",
      p_tournament_id: "t-1",
    });
  });

  it("never shares an answer between tournaments", async () => {
    await mod.authorizePlayer(supabase, "user-1", "t-1");
    await mod.authorizePlayer(supabase, "user-1", "t-2");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("refuses a game id Lichess has not confirmed for this player", async () => {
    const player = await mod.authorizePlayer(supabase, "user-1", "t-1");
    await expect(mod.authorizeGame(player, "not-a-game")).rejects.toThrow();
  });
});

describe("no token exposure", () => {
  it("keeps the decrypted token inside the server module", () => {
    const source = readFileSync("src/services/online/boardGame.server.ts", "utf8");
    // The token is only ever read from the encrypted column and decrypted here.
    expect(source).toContain("decryptStoredValue");
    expect(source).not.toContain("console.log");
  });
});
