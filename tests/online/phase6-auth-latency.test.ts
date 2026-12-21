// Phase 6 — authorization latency fix: behaviour and safety.
//
// Two things are pinned here: the rules the faster sign-in check applies (a
// token must still be for this project, this audience, unexpired and carry a
// subject), and the honesty of the corrected clock measurement.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import {
  checkAccessTokenClaims,
  expectedIssuer,
  isLocallyVerifiable,
  jwksUrl,
  LOCAL_IDENTITY_TTL_MS,
} from "@/lib/auth/jwt-claims";
import {
  correctedRelayToBrowserMs,
  describeCalibration,
  estimateClockOffset,
} from "@/lib/online/clock-sync";

const read = (path: string) => readFileSync(path, "utf8");
const middleware = read("src/integrations/supabase/auth-middleware.ts");
const boardAuthz = read("src/services/online/boardGame.server.ts");
const relay = read("src/routes/api/board/stream.$gameId.ts");

const ISSUER = "https://abc.supabase.co/auth/v1";
const base = {
  sub: "user-1",
  aud: "authenticated",
  iss: ISSUER,
  exp: Math.floor(Date.now() / 1000) + 3600,
};

describe("sign-in claim rules", () => {
  it("accepts a token for this project, audience and lifetime", () => {
    const result = checkAccessTokenClaims({ ...base, email: "a@b.c" }, { issuer: ISSUER });
    expect(result).toEqual({ ok: true, id: "user-1", email: "a@b.c" });
  });

  it("refuses a token from another project", () => {
    const result = checkAccessTokenClaims(
      { ...base, iss: "https://other/auth/v1" },
      {
        issuer: ISSUER,
      },
    );
    expect(result).toEqual({ ok: false, reason: "wrong_issuer" });
  });

  it("refuses a token minted for another audience", () => {
    expect(checkAccessTokenClaims({ ...base, aud: "anon" }, { issuer: ISSUER })).toEqual({
      ok: false,
      reason: "wrong_audience",
    });
  });

  it("refuses an expired token", () => {
    const expired = { ...base, exp: Math.floor(Date.now() / 1000) - 1 };
    expect(checkAccessTokenClaims(expired, { issuer: ISSUER })).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("refuses a token with no subject", () => {
    expect(checkAccessTokenClaims({ ...base, sub: "" }, { issuer: ISSUER })).toEqual({
      ok: false,
      reason: "no_subject",
    });
  });

  it("derives the published key location and issuer from the project url", () => {
    expect(jwksUrl("https://abc.supabase.co/")).toBe(
      "https://abc.supabase.co/auth/v1/.well-known/jwks.json",
    );
    expect(expectedIssuer("https://abc.supabase.co")).toBe(ISSUER);
  });
});

describe("which tokens can be checked locally", () => {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = (alg: string) => `${encode({ alg, typ: "JWT" })}.${encode(base)}.sig`;

  it("checks asymmetrically signed tokens locally", () => {
    expect(isLocallyVerifiable(token("ES256"))).toBe(true);
    expect(isLocallyVerifiable(token("RS256"))).toBe(true);
  });

  it("falls back for legacy shared-secret tokens", () => {
    expect(isLocallyVerifiable(token("HS256"))).toBe(false);
  });

  it("refuses to treat rubbish as a token", () => {
    expect(isLocallyVerifiable("not-a-token")).toBe(false);
    expect(isLocallyVerifiable("")).toBe(false);
  });
});

describe("the sign-in check itself", () => {
  it("verifies a signature on every request with the project's published keys", () => {
    expect(middleware).toContain("createRemoteJWKSet");
    expect(middleware).toContain("jwtVerify(token, keys(supabaseUrl)");
    expect(middleware).toContain('audience: "authenticated"');
  });

  it("still performs the remote check when a token cannot be verified locally", () => {
    expect(middleware).toContain("supabase.auth.getUser(token)");
  });

  it("refuses the request when neither route can confirm the caller", () => {
    expect(middleware).toContain('throw serverError("Unauthorized", 401)');
  });

  it("never shares a cache entry between tokens", () => {
    expect(middleware).toContain("identityCache.set(token");
    expect(middleware).toContain("identityCache.get(token)");
  });

  it("bounds how long a verified identity is reused", () => {
    expect(LOCAL_IDENTITY_TTL_MS).toBe(60_000);
    expect(middleware).toContain("const IDENTITY_TTL_MS = LOCAL_IDENTITY_TTL_MS");
  });

  it("is the same check for the live stream as for every move", () => {
    expect(relay).toContain("verifyAccessToken(supabase, token, supabaseUrl)");
    expect(relay).not.toContain("supabase.auth.getUser(token)");
  });
});

describe("permission reuse", () => {
  it("is bounded by the same window as the sign-in check", () => {
    expect(boardAuthz).toContain("const CONTEXT_TTL_MS = 60_000");
  });

  it("is still keyed to one player in one tournament", () => {
    expect(boardAuthz).toContain("const cacheKey = `${userId}:${tournamentId}`");
  });

  it("still clears on withdrawal, revocation and detachment", () => {
    expect(boardAuthz).toContain("export function forgetAuthorizedPlayer(");
    expect(boardAuthz).toContain("export function forgetPlayerAuthorizations(");
    expect(boardAuthz).toContain("export function forgetTournamentAuthorizations(");
  });

  it("reports reuse without changing the decision", () => {
    expect(boardAuthz).toContain("marks.cached = true");
    expect(boardAuthz).toContain("marks.cached = false");
  });
});

describe("clock calibration", () => {
  it("estimates the offset from the fastest round trip", () => {
    const calibration = estimateClockOffset([
      { sentAt: 1_000, serverAt: 6_100, receivedAt: 1_400 },
      { sentAt: 2_000, serverAt: 7_010, receivedAt: 2_020 },
    ]);
    // Fastest trip: 20 ms, midpoint 2010, server said 7010 -> offset -5000.
    expect(calibration).toEqual({
      offsetMs: -5_000,
      uncertaintyMs: 10,
      roundTripMs: 20,
      probes: 2,
    });
  });

  it("says so instead of inventing a number when nothing was measured", () => {
    expect(estimateClockOffset([])).toBeNull();
    expect(describeCalibration(null)).toBe("not calibrated");
  });

  it("labels every corrected figure as an estimate with its margin", () => {
    const calibration = estimateClockOffset([{ sentAt: 0, serverAt: 5_050, receivedAt: 100 }]);
    expect(describeCalibration(calibration)).toBe("estimated ±50 ms");
  });

  it("corrects the server-to-browser stretch onto one clock", () => {
    const calibration = estimateClockOffset([
      { sentAt: 1_000, serverAt: 6_000, receivedAt: 1_000 },
    ]);
    // Server clock runs 5000 ms ahead; a chunk written at 6200 reaching the
    // browser at 1300 travelled 100 ms.
    expect(correctedRelayToBrowserMs(6_200, 1_300, calibration)).toBe(100);
  });

  it("never reports an impossible negative travel time", () => {
    const calibration = estimateClockOffset([
      { sentAt: 1_000, serverAt: 6_000, receivedAt: 1_000 },
    ]);
    expect(correctedRelayToBrowserMs(6_500, 1_300, calibration)).toBe(0);
  });

  it("reports nothing at all before calibration", () => {
    expect(correctedRelayToBrowserMs(1, 2, null)).toBeNull();
  });
});

describe("no secret ever reaches the browser", () => {
  it("keeps tokens and keys server-side", () => {
    const clockSync = read("src/lib/online/clock-sync.ts");
    const claims = read("src/lib/auth/jwt-claims.ts");
    for (const source of [clockSync, claims]) {
      expect(source).not.toContain("SUPABASE_PUBLISHABLE_KEY");
      expect(source).not.toContain("accessToken");
    }
  });

  it("returns only a timestamp from the clock endpoint", () => {
    const fns = read("src/services/online/boardGame.functions.ts");
    expect(fns).toContain("({ serverAt: Date.now() })");
  });
});
