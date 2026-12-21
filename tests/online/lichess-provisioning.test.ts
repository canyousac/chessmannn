/**
 * Online Tournaments, Phase 3 — provisioning guards.
 *
 * These pin the rules the phase promises: the organizer grant is explicit and
 * minimal, Swiss stays gated behind the Lichess team prerequisite, a repeated
 * click can never create a second external tournament, and nothing in the
 * Phase 3 code enrolls players, stores tokens on the integration record or
 * touches gameplay APIs.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_ARENA_TIME_CONTROL,
  LICHESS_ORGANIZER_SCOPES,
  LICHESS_ORGANIZER_SCOPE_PARAM,
  LICHESS_NAME_MAX,
  STALE_LINKING_MS,
  buildArenaCreateBody,
  buildSwissCreateBody,
  decideProvisioning,
  describeLichessFailure,
  hasOrganizerScope,
  lichessTournamentName,
  lichessTournamentUrl,
  parseScopes,
  swissTeamConfigured,
} from "@/lib/lichess/provisioning";
import { buildLichessAuthorizeUrl, LICHESS_SCOPE_PARAM } from "@/lib/lichess/oauth";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const provider = read("src/services/lichess/lichessTournament.server.ts");
const functions = read("src/services/online/onlineProvisioning.functions.ts");
const card = read("src/components/online/LichessProvisioningCard.tsx");

describe("Phase 3 — OAuth scopes", () => {
  it("asks for exactly one extra scope, the documented minimum for creation", () => {
    expect(LICHESS_ORGANIZER_SCOPES).toEqual(["tournament:write"]);
    expect(LICHESS_ORGANIZER_SCOPE_PARAM).toBe("tournament:write");
  });

  it("leaves the Phase 1 player grant scope-less", () => {
    expect(LICHESS_SCOPE_PARAM).toBe("");
    const url = buildLichessAuthorizeUrl({
      clientId: "chessmanager.in",
      redirectUri: "https://example.test/cb",
      state: "s",
      codeChallenge: "c",
    });
    expect(new URL(url).searchParams.get("scope")).toBeNull();
  });

  it("requests the organizer scope only when explicitly asked for", () => {
    const url = buildLichessAuthorizeUrl({
      clientId: "chessmanager.in",
      redirectUri: "https://example.test/cb",
      state: "s",
      codeChallenge: "c",
      scope: LICHESS_ORGANIZER_SCOPE_PARAM,
    });
    expect(new URL(url).searchParams.get("scope")).toBe("tournament:write");
  });

  it("recognizes a stored grant that may create tournaments", () => {
    expect(parseScopes("tournament:write team:lead")).toEqual(["tournament:write", "team:lead"]);
    expect(hasOrganizerScope("tournament:write")).toBe(true);
    expect(hasOrganizerScope("preference:read")).toBe(false);
    expect(hasOrganizerScope("")).toBe(false);
    expect(hasOrganizerScope(null)).toBe(false);
  });
});

describe("Phase 3 — Swiss decision gate", () => {
  it("treats Swiss as unavailable until a Lichess team is configured", () => {
    expect(swissTeamConfigured(null)).toBe(false);
    expect(swissTeamConfigured("   ")).toBe(false);
    expect(swissTeamConfigured("chessmanager-in")).toBe(true);
  });

  it("targets the team-scoped Swiss endpoint, never a generic one", () => {
    expect(provider).toContain("/swiss/new/");
    expect(provider).toContain("encodeURIComponent(teamId)");
  });

  it("refuses a Swiss request when no team id is configured", () => {
    expect(functions).toContain('data.format === "swiss" && !teamId');
  });
});

describe("Phase 3 — idempotency", () => {
  const now = Date.parse("2026-09-19T18:00:00.000Z");
  const at = (offsetMs: number) => new Date(now - offsetMs).toISOString();

  it("creates when nothing exists", () => {
    expect(decideProvisioning(null, now)).toEqual({ action: "create" });
  });

  it("reuses an existing linked mapping instead of creating a second one", () => {
    expect(
      decideProvisioning(
        { status: "linked", external_tournament_id: "abc123XY", updated_at: at(0) },
        now,
      ),
    ).toEqual({ action: "reuse" });
  });

  it("blocks a second tab while a claim is in flight", () => {
    expect(
      decideProvisioning(
        { status: "linking", external_tournament_id: null, updated_at: at(5000) },
        now,
      ),
    ).toEqual({ action: "in_progress" });
  });

  it("lets an abandoned claim be retried once it is stale", () => {
    expect(
      decideProvisioning(
        {
          status: "linking",
          external_tournament_id: null,
          updated_at: at(STALE_LINKING_MS + 1000),
        },
        now,
      ),
    ).toEqual({ action: "create" });
  });

  it("allows a retry after a failed attempt, which never holds an external id", () => {
    expect(
      decideProvisioning(
        { status: "failed", external_tournament_id: null, updated_at: at(0) },
        now,
      ),
    ).toEqual({ action: "create" });
  });

  it("only writes status linked together with the confirmed external id", () => {
    expect(functions).toContain(
      'status: "linked",\n          external_tournament_id: created.externalId',
    );
  });
});

describe("Phase 3 — provider requests", () => {
  it("clamps the tournament name to what Lichess accepts", () => {
    const long = "A very long ChessManager tournament name that exceeds the limit";
    expect(lichessTournamentName(long).length).toBeLessThanOrEqual(LICHESS_NAME_MAX);
    expect(lichessTournamentName("  Spaced   Out  ")).toBe("Spaced Out");
  });

  it("builds an Arena body with standard variant and unrated defaults", () => {
    const body = buildArenaCreateBody({
      name: "Test Arena",
      minutes: 60,
      rated: false,
      ...DEFAULT_ARENA_TIME_CONTROL,
    });
    expect(body["name"]).toBe("Test Arena");
    expect(body["variant"]).toBe("standard");
    expect(body["rated"]).toBe("false");
    expect(body["clockTime"]).toBe("10");
    expect(body["clockIncrement"]).toBe("5");
  });

  it("builds a Swiss body with the dotted clock fields Lichess expects", () => {
    const body = buildSwissCreateBody({
      name: "Test Swiss",
      clockLimit: 180,
      clockIncrement: 2,
      nbRounds: 5,
      rated: false,
    });
    expect(body["clock.limit"]).toBe("180");
    expect(body["nbRounds"]).toBe("5");
  });

  it("serializes requests and backs off on 429, per Lichess API tips", () => {
    expect(provider).toContain("sequence(");
    expect(describeLichessFailure(429)).toMatch(/rate limiting/i);
  });

  it("links to the right public URL per format", () => {
    expect(lichessTournamentUrl("arena", "abc")).toBe("https://lichess.org/tournament/abc");
    expect(lichessTournamentUrl("swiss", "abc")).toBe("https://lichess.org/swiss/abc");
  });
});

describe("Phase 3 — safety boundaries", () => {
  it("never logs or returns the access token", () => {
    for (const source of [provider, functions, card]) {
      expect(source).not.toMatch(/console\.(log|info|warn|error)/);
    }
    // The card is browser code: it must not handle a token value at all.
    expect(card).not.toMatch(/accessToken|access_token/);
  });

  it("keeps tokens out of the integration record", () => {
    expect(functions).not.toMatch(/access_token/);
  });

  it("maps provider failures to human copy without raw payloads", () => {
    expect(describeLichessFailure(403)).toMatch(/Re-authorize/);
    expect(describeLichessFailure(500)).toMatch(/temporarily unavailable/);
    expect(provider).toContain('await response.text().catch(() => "")');
  });

  it("authorizes every call through the signed-in organizer, never client input", () => {
    expect(functions).toContain("requireSupabaseAuth");
    expect(functions).toContain("context.userId");
    expect(functions).not.toContain("supabaseAdmin");
  });

  it("adds no player enrollment, board, streaming or polling code", () => {
    for (const source of [provider, functions, card]) {
      // The "not Board API compatible" label on the 10+0 preset and the
      // isBoardApiTimeControl classification helper are wording, not gameplay
      // code; strip them before applying the Phase 3 boundary check.
      const stripped = source
        .replace(/Board API compatible/g, "")
        .replace(/isBoardApiTimeControl/g, "");
      expect(stripped).not.toMatch(/board|stream|setInterval|enrollment/i);
    }
  });
});
