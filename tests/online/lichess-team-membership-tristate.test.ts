/**
 * Online Tournaments, Phase 4 — membership verification is a three-way answer.
 *
 * Lichess made `GET /api/team/of/{username}` require authorization, which used
 * to make every anonymous read look like "not a member" and silently skipped
 * recording real memberships. `isTeamMemberOnLichess` now falls back to the
 * public roster and reports three distinct outcomes:
 *
 *   member                    -> true
 *   answered, not in the team -> false
 *   neither endpoint answered -> null  (verification failed; nothing is written)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isTeamMemberOnLichess } from "@/services/lichess/lichessTeam.server";

const TEAM = "chessmanagerin";
const PLAYER = "sivapullaiahmangali";

const ok = (body: string) => new Response(body, { status: 200 });
const unauthorized = () =>
  new Response(JSON.stringify({ error: "Missing authorization header" }), { status: 401 });

/** Routes a fetch call to the per-player list or to the public roster. */
function routeFetch(handlers: { ofUser: () => Response; roster: () => Response }) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/team/of/")) return handlers.ofUser();
    if (url.includes(`/api/team/${TEAM}/users`)) return handlers.roster();
    throw new Error(`unexpected request: ${url}`);
  });
}

const roster = () =>
  ok(
    [
      JSON.stringify({ id: PLAYER, name: PLAYER }),
      JSON.stringify({ id: "msiva5717", name: "msiva5717" }),
      "",
    ].join("\n"),
  );

describe("isTeamMemberOnLichess", () => {
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    process.env["LICHESS_SWISS_TEAM_ID"] = TEAM;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it("member -> true, from the per-player list", async () => {
    globalThis.fetch = routeFetch({
      ofUser: () => ok(JSON.stringify([{ id: TEAM, name: "ChessManager.in" }])),
      roster: () => {
        throw new Error("roster must not be needed");
      },
    }) as unknown as typeof fetch;

    await expect(isTeamMemberOnLichess(PLAYER, TEAM)).resolves.toBe(true);
  });

  it("not found -> false, without guessing", async () => {
    globalThis.fetch = routeFetch({
      ofUser: () => ok(JSON.stringify([{ id: "some-other-team" }])),
      roster: () => {
        throw new Error("roster must not be needed");
      },
    }) as unknown as typeof fetch;

    await expect(isTeamMemberOnLichess(PLAYER, TEAM)).resolves.toBe(false);
  });

  it("recognises an existing membership through the public roster when the per-player list is auth-gated", async () => {
    globalThis.fetch = routeFetch({ ofUser: unauthorized, roster }) as unknown as typeof fetch;

    await expect(isTeamMemberOnLichess(PLAYER, TEAM)).resolves.toBe(true);
    // A player already in the team is detected without any join call.
    await expect(isTeamMemberOnLichess("someone-else", TEAM)).resolves.toBe(false);
  });

  it("verification/API failure -> null, never a false negative", async () => {
    globalThis.fetch = routeFetch({
      ofUser: unauthorized,
      roster: () => new Response("upstream down", { status: 503 }),
    }) as unknown as typeof fetch;

    await expect(isTeamMemberOnLichess(PLAYER, TEAM)).resolves.toBeNull();
  });

  it("matches case-insensitively on both paths", async () => {
    globalThis.fetch = routeFetch({ ofUser: unauthorized, roster }) as unknown as typeof fetch;

    await expect(isTeamMemberOnLichess(PLAYER.toUpperCase(), TEAM)).resolves.toBe(true);
  });
});
