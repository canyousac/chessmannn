/**
 * Online Tournaments, Phase 6 — Arena join failure investigation.
 *
 * THE BUG (observed live). A connected, eligible, "permission allowed" player
 * pressed Join and saw "Lichess didn't let your account into this tournament."
 * That copy is reached from exactly one place: a provider refusal mapped to
 * `not_eligible`, which the old code produced for every HTTP 403 — without ever
 * reading the body Lichess sent with it.
 *
 * Lichess answers an unknown/absent token with 401 ("No such token", verified
 * live against the public API) and a *valid* token that lacks the required
 * scope with 403 plus a "Missing scope" body. The old mapping therefore turned
 * a re-authorization problem into an eligibility dead end the player could not
 * act on, and discarded the only evidence that said so.
 *
 * THE FIX. The provider now reads and sanitizes the body, narrows the reason
 * with it, treats "already in" as success, and a server-only diagnostic records
 * the refusal. `pairMeAsap` is sent only on a started Arena.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  describeJoinFailure,
  isAlreadyJoinedError,
  isMissingScopeError,
  joinFailureFrom,
  sanitizeProviderError,
} from "@/lib/online/participation";
import { joinBodyParams } from "@/lib/online/pairing";
import { lichessOnlineProvider } from "@/services/online/lichessOnlineProvider.server";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const lobbyFns = read("src/services/online/onlineLobby.functions.ts");
const provider = read("src/services/online/lichessOnlineProvider.server.ts");
const diagnostics = read("src/services/online/joinDiagnostics.server.ts");

const TOKEN = "lip_secretTokenValue";
const ARENA = { externalId: "abcd1234", format: "arena" as const };

let calls: Array<{ url: string; init: RequestInit }> = [];

function respond(status: number, body: string) {
  return vi.fn(async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body, { status });
  });
}

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/* -------------------------------------------------------------------------- */
/* 1 — Successful join                                                         */
/* -------------------------------------------------------------------------- */

describe("Arena join — success", () => {
  it("reports ok for a plain 200 { ok: true }", async () => {
    vi.stubGlobal("fetch", respond(200, JSON.stringify({ ok: true })));
    const outcome = await lichessOnlineProvider.join(ARENA, TOKEN);
    expect(outcome.ok).toBe(true);
    expect(calls[0]?.url).toBe("https://lichess.org/api/tournament/abcd1234/join");
  });

  it("never lets the token reach a body, a log or a diagnostic", async () => {
    vi.stubGlobal("fetch", respond(200, JSON.stringify({ ok: true })));
    await lichessOnlineProvider.join(ARENA, TOKEN);
    const body = String(calls[0]?.init.body ?? "");
    expect(body).not.toContain(TOKEN);
    // The provider file itself logs nothing at all.
    expect(provider).not.toMatch(/console\.(log|info|warn|error)/);
    // Diagnostics carry identity and status only — never a credential.
    expect(diagnostics).not.toMatch(/accessToken|encrypted|authorization/i);
    expect(sanitizeProviderError(`failed with Bearer ${TOKEN}`)).not.toContain(TOKEN);
    expect(sanitizeProviderError(`{"access_token":"${TOKEN}"}`)).not.toContain(TOKEN);
  });
});

/* -------------------------------------------------------------------------- */
/* 2-4 — Refusals are read, not guessed                                        */
/* -------------------------------------------------------------------------- */

describe("Arena join — refusals", () => {
  it("maps a 403 'Missing scope' to a re-authorization, not an eligibility dead end", async () => {
    vi.stubGlobal(
      "fetch",
      respond(403, JSON.stringify({ error: "Missing scope: tournament:write" })),
    );
    const outcome = await lichessOnlineProvider.join(ARENA, TOKEN);
    expect(outcome).toMatchObject({ ok: false, reason: "not_authorized", status: 403 });
    if (!outcome.ok) expect(outcome.providerError).toContain("Missing scope");
    expect(describeJoinFailure("not_authorized")).toMatch(/Authorize again/i);
  });

  it("keeps a genuine 403 eligibility refusal as not_eligible", async () => {
    vi.stubGlobal("fetch", respond(403, JSON.stringify({ error: "Your rating is too high" })));
    const outcome = await lichessOnlineProvider.join(ARENA, TOKEN);
    expect(outcome).toMatchObject({ ok: false, reason: "not_eligible", status: 403 });
  });

  it("maps 401 to a re-authorization", async () => {
    vi.stubGlobal("fetch", respond(401, JSON.stringify({ error: "No such token" })));
    const outcome = await lichessOnlineProvider.join(ARENA, TOKEN);
    expect(outcome).toMatchObject({ ok: false, reason: "not_authorized", status: 401 });
  });

  it("maps an unknown/stale external tournament id (404) to closed", async () => {
    vi.stubGlobal("fetch", respond(404, JSON.stringify({ error: "Not found" })));
    const outcome = await lichessOnlineProvider.join(ARENA, TOKEN);
    expect(outcome).toMatchObject({ ok: false, reason: "tournament_closed", status: 404 });
    expect(describeJoinFailure("tournament_closed")).toMatch(/isn't accepting players/i);
  });

  it("maps a 200 { error } refusal through the same rules", async () => {
    vi.stubGlobal("fetch", respond(200, JSON.stringify({ error: "Tournament is finished" })));
    const outcome = await lichessOnlineProvider.join(ARENA, TOKEN);
    expect(outcome).toMatchObject({ ok: false, reason: "tournament_closed", status: 400 });
  });

  it("classifies bodies with the pure rules", () => {
    expect(isMissingScopeError("Missing scope: tournament:write")).toBe(true);
    expect(isMissingScopeError("Your rating is too high")).toBe(false);
    expect(joinFailureFrom(403, "Missing scope: tournament:write")).toBe("not_authorized");
    expect(joinFailureFrom(403, null)).toBe("not_eligible");
    expect(joinFailureFrom(500, null)).toBe("provider_unavailable");
  });
});

/* -------------------------------------------------------------------------- */
/* 5 — Already joined is a state, not a failure                                */
/* -------------------------------------------------------------------------- */

describe("Arena join — idempotency", () => {
  it("treats 'already in the tournament' as joined", async () => {
    vi.stubGlobal(
      "fetch",
      respond(200, JSON.stringify({ error: "You are already in the tournament" })),
    );
    const outcome = await lichessOnlineProvider.join(ARENA, TOKEN);
    expect(outcome).toEqual({ ok: true, alreadyJoined: true });
    expect(isAlreadyJoinedError("Already joined")).toBe(true);
  });

  it("records that state through the single participation writer, without a second row", () => {
    expect(lobbyFns).toContain("outcome.alreadyJoined === true");
    expect(lobbyFns).toContain("LOBBY_MESSAGES.alreadyJoined");
    // One writer, upserting per (tournament, player).
    expect(lobbyFns).not.toMatch(/\.insert\(/);
    // A confirmed record short-circuits before any Lichess call at all.
    expect(lobbyFns).toContain('if (existing.state === "joined")');
  });

  it("a failed join is stored as join_failed and never as joined", () => {
    expect(lobbyFns).toMatch(/if \(!outcome\.ok\)[\s\S]{0,400}state: "join_failed"/);
    expect(lobbyFns).toMatch(
      /if \(!outcome\.ok\)[\s\S]{0,900}throw serverError\(describeJoinFailure/,
    );
    // ...and a later successful attempt goes through the same writer.
    expect(lobbyFns).toMatch(/state,\s*\n\s*verified: confirmed,/);
  });
});

/* -------------------------------------------------------------------------- */
/* 6 — pairMeAsap timing                                                       */
/* -------------------------------------------------------------------------- */

describe("Arena join — pairMeAsap timing", () => {
  it("sends nothing extra before the Arena has started", async () => {
    vi.stubGlobal("fetch", respond(200, JSON.stringify({ ok: true })));
    await lichessOnlineProvider.join(ARENA, TOKEN);
    expect(String(calls[0]?.init.body ?? "")).toBe("");
    expect([...joinBodyParams("arena").keys()]).toEqual([]);
  });

  it("sends pairMeAsap=true only when the caller asks (started Arena)", async () => {
    vi.stubGlobal("fetch", respond(200, JSON.stringify({ ok: true })));
    await lichessOnlineProvider.join(ARENA, TOKEN, { pairMeAsap: true });
    expect(String(calls[0]?.init.body ?? "")).toBe("pairMeAsap=true");
  });

  it("never sends it for Swiss", () => {
    expect([...joinBodyParams("swiss", { pairMeAsap: true }).keys()]).toEqual([]);
  });

  it("gates the lobby join on the reported phase and the renewal on a started Arena", () => {
    expect(lobbyFns).toContain('status?.phase === "started"');
    expect(lobbyFns).toContain("provider.join(ref, token, { pairMeAsap })");
    const renewal = read("src/services/online/pairing.functions.ts");
    expect(renewal).toContain('status.phase !== "started"');
    expect(renewal).toContain("{ pairMeAsap: true }");
  });
});

/* -------------------------------------------------------------------------- */
/* 7 — Identity comes from the server, never the browser                       */
/* -------------------------------------------------------------------------- */

describe("Arena join — identity and diagnostics", () => {
  it("resolves the Lichess account server-side from the signed-in profile", () => {
    expect(lobbyFns).toContain("loadAccount(context.supabase, context.userId)");
    // The only browser input is the ChessManager tournament id.
    expect(lobbyFns).toContain("tournamentInput");
    expect(lobbyFns).not.toMatch(/data\.(lichessUsername|username|externalId|accessToken)/);
  });

  it("records a safe diagnostic for every refusal", () => {
    expect(lobbyFns).toContain("reportJoinFailure");
    for (const field of [
      "tournamentId",
      "externalTournamentId",
      "lichessUsername",
      "lichessUserId",
      "httpStatus",
      "providerError",
      "arenaPhase",
      "at:",
    ]) {
      expect(diagnostics).toContain(field);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 8 — Rate limiting LAST: a 429 arms the shared provider cooldown             */
/* -------------------------------------------------------------------------- */

describe("Arena join — rate limiting", () => {
  it("maps 429 to rate_limited", async () => {
    vi.stubGlobal("fetch", respond(429, ""));
    const outcome = await lichessOnlineProvider.join(ARENA, TOKEN);
    expect(outcome).toMatchObject({ ok: false, reason: "rate_limited", status: 429 });
  });
});
