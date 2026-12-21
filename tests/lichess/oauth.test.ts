import { describe, expect, it } from "vitest";

import {
  LICHESS_CALLBACK_PATH,
  LICHESS_SCOPES,
  buildLichessAuthorizeUrl,
  buildLichessReturnUrl,
  isLichessCallbackOutcome,
} from "@/lib/lichess/oauth";

describe("Lichess OAuth helpers (Phase 1)", () => {
  it("requests no scopes — identity only", () => {
    expect(LICHESS_SCOPES).toEqual([]);
  });

  it("builds a PKCE authorization URL without any secret", () => {
    const url = new URL(
      buildLichessAuthorizeUrl({
        clientId: "chessmanager.in",
        redirectUri: `https://example.com${LICHESS_CALLBACK_PATH}`,
        state: "state-123",
        codeChallenge: "challenge-abc",
      }),
    );
    expect(url.origin + url.pathname).toBe("https://lichess.org/oauth");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe("challenge-abc");
    expect(url.searchParams.get("state")).toBe("state-123");
    expect(url.searchParams.get("scope")).toBeNull();
    expect(url.toString()).not.toContain("client_secret");
    expect(url.toString()).not.toContain("code_verifier");
  });

  it("returns the player with a coarse outcome only", () => {
    const url = buildLichessReturnUrl("https://example.com", "error");
    expect(url).toBe("https://example.com/settings?section=profile&lichess=error");
    expect(isLichessCallbackOutcome("connected")).toBe(true);
    expect(isLichessCallbackOutcome("token")).toBe(false);
  });
});
