// Phase 6 conformance — the documented 429 back-off, wired into every request
// path that talks to Lichess.
//
// Official guidance (https://lichess.org/page/api-tips): "Only make one request
// at a time. If you receive an HTTP response with a 429 status, please wait a
// full minute before resuming API usage."
//
// These tests prove the shared gate in `src/lib/online/rate-limit.ts` is armed
// by a 429 and that the NEXT call is refused locally — no fetch at all — rather
// than retried.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "organizer-token";

function respond(status: number, body = "{}"): Response {
  return new Response(body, { status, headers: { "content-type": "application/json" } });
}

describe("Phase 6 conformance — Arena creation backs off after a 429", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const input = {
    name: "Rapid Proof",
    clockTime: 10,
    clockIncrement: 5,
    minutes: 70,
    rated: false,
  };

  it("arms the cooldown on a 429 and performs no fetch on the next request", async () => {
    const fetchSpy = vi.fn(async () => respond(429, "Too Many Requests"));
    vi.stubGlobal("fetch", fetchSpy);
    const { createArenaTournament } = await import("@/services/lichess/lichessTournament.server");

    await expect(createArenaTournament(TOKEN, input)).rejects.toMatchObject({ status: 429 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Same status, but refused locally: no second request reaches Lichess.
    await expect(createArenaTournament(TOKEN, input)).rejects.toMatchObject({ status: 429 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("does not retry automatically after the 429", async () => {
    const fetchSpy = vi.fn(async () => respond(429));
    vi.stubGlobal("fetch", fetchSpy);
    const { createArenaTournament } = await import("@/services/lichess/lichessTournament.server");
    await expect(createArenaTournament(TOKEN, input)).rejects.toThrow();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("leaves a healthy path untouched", async () => {
    const fetchSpy = vi.fn(async () => respond(200, JSON.stringify({ id: "abcd1234" })));
    vi.stubGlobal("fetch", fetchSpy);
    const { createArenaTournament } = await import("@/services/lichess/lichessTournament.server");
    const created = await createArenaTournament(TOKEN, input);
    expect(created.externalId).toBe("abcd1234");
    const again = await createArenaTournament(TOKEN, input);
    expect(again.externalId).toBe("abcd1234");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe("Phase 6 conformance — the Board API backs off per token", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("arms the cooldown on a 429 move and refuses the next move without fetching", async () => {
    const fetchSpy = vi.fn(async () => respond(429, "Too Many Requests"));
    vi.stubGlobal("fetch", fetchSpy);
    const { makeMove } = await import("@/services/online/lichessBoardProvider.server");

    const first = await makeMove("game1234", "e2e4", "player-token");
    expect(first).toMatchObject({ ok: false, status: 429 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const second = await makeMove("game1234", "e7e5", "player-token");
    expect(second).toMatchObject({ ok: false, status: 429 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("keeps the cooldown scoped to the rate-limited token", async () => {
    const fetchSpy = vi.fn(async (url: string) =>
      url.includes("e2e4") ? respond(429) : respond(200, "{}"),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const { makeMove } = await import("@/services/online/lichessBoardProvider.server");

    await makeMove("game1234", "e2e4", "player-a");
    expect(await makeMove("game1234", "d2d4", "player-b")).toEqual({ ok: true });
    // player-a is still cooling down; player-b was unaffected.
    await makeMove("game1234", "d2d4", "player-a");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe("Phase 6 conformance — the team module serializes and backs off", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps only one team request in flight at a time", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchSpy = vi.fn(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return respond(200, JSON.stringify({ id: "chessmanagerin", nbMembers: 2, open: true }));
    });
    vi.stubGlobal("fetch", fetchSpy);
    const { fetchTeamSummary } = await import("@/services/lichess/lichessTeam.server");

    await Promise.all([
      fetchTeamSummary("chessmanagerin"),
      fetchTeamSummary("chessmanagerin"),
      fetchTeamSummary("chessmanagerin"),
    ]);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(maxInFlight).toBe(1);
  });

  it("arms the cooldown on a 429 and performs no fetch on the next call", async () => {
    const fetchSpy = vi.fn(async () => respond(429, "Too Many Requests"));
    vi.stubGlobal("fetch", fetchSpy);
    const { fetchTeamSummary, joinTeamAsUser } =
      await import("@/services/lichess/lichessTeam.server");

    expect(await fetchTeamSummary("chessmanagerin")).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    expect(await fetchTeamSummary("chessmanagerin")).toBeNull();
    const join = await joinTeamAsUser({ accessToken: "player", teamId: "chessmanagerin" });
    expect(join).toEqual({ accepted: false, reason: "rate_limited" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
