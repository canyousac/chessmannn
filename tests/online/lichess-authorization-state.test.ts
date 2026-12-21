/**
 * Online Tournaments, Phase 3 FIX — the authorization state machine.
 *
 * Root cause pinned here: Lichess does NOT report granted-scope state back to
 * the callback, so a provider-returned scope list can never be the
 * authorization-success signal. These tests keep the corrected rule in place:
 * ChessManager records what it requested for a callback that completed, and
 * only a real 401/403 from Lichess demotes the connection.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  LICHESS_ORGANIZER_SCOPE_PARAM,
  PROVISIONING_LABELS,
  PROVISIONING_MESSAGES,
  decideProvisioning,
  hasOrganizerScope,
  isAuthorizationFailureStatus,
  resolveKnownScopes,
} from "@/lib/lichess/provisioning";
import { decodeOAuthStatePurpose, encodeOAuthState } from "@/lib/lichess/oauth";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const callback = read("src/routes/api/public/lichess/callback.ts");
const lichessServer = read("src/services/lichess/lichess.server.ts");
const functions = read("src/services/online/onlineProvisioning.functions.ts");
const card = read("src/components/online/LichessProvisioningCard.tsx");
const provider = read("src/services/lichess/lichessTournament.server.ts");

describe("1. Callback success records the authorization state", () => {
  it("tags the requested purpose onto the server-minted state value", () => {
    const state = encodeOAuthState("organizer", "random-value");
    expect(decodeOAuthStatePurpose(state)).toBe("organizer");
    expect(decodeOAuthStatePurpose(encodeOAuthState("identity", "x"))).toBe("identity");
    expect(decodeOAuthStatePurpose("garbage")).toBe("identity");
  });

  it("persists the organizer scope after a completed organizer callback", () => {
    expect(callback).toContain("decodeOAuthStatePurpose(state)");
    expect(callback).toContain("LICHESS_ORGANIZER_SCOPE_PARAM");
    expect(callback).toContain("requestedScopes");
    expect(lichessServer).toContain("resolveKnownScopes(input.scopes, input.requestedScopes)");
    expect(hasOrganizerScope(resolveKnownScopes("", LICHESS_ORGANIZER_SCOPE_PARAM))).toBe(true);
  });
});

describe("2. The callback does not require returned scope data", () => {
  it("treats an empty provider scope echo as the requested grant", () => {
    expect(resolveKnownScopes(null, "tournament:write")).toBe("tournament:write");
    expect(resolveKnownScopes("", "tournament:write")).toBe("tournament:write");
  });

  it("still prefers a scope list when Lichess does send one", () => {
    expect(resolveKnownScopes("tournament:write", "")).toBe("tournament:write");
  });

  it("never derives identity or permission from callback URL parameters", () => {
    expect(callback).toContain("pending.profileId");
    expect(callback).not.toMatch(/searchParams\.get\("scope"\)/);
    expect(callback).not.toMatch(/searchParams\.get\("profile/);
  });

  it("keeps the Phase 1 callback guarantees: single use, PKCE, no token leak", () => {
    expect(callback).toContain("consumePendingAuthorization");
    expect(lichessServer).toContain("code_verifier");
    expect(read("src/lib/lichess/oauth.ts")).toContain("S256");
    expect(callback).not.toMatch(/console\.(log|error|warn)/);
    expect(lichessServer).not.toMatch(/console\.(log|error|warn)/);
  });
});

describe("3. Insufficient permission causes a reauthorization state", () => {
  it("recognises the provider statuses that mean 'not permitted'", () => {
    expect(isAuthorizationFailureStatus(401)).toBe(true);
    expect(isAuthorizationFailureStatus(403)).toBe(true);
    expect(isAuthorizationFailureStatus(429)).toBe(false);
    expect(isAuthorizationFailureStatus(500)).toBe(false);
  });

  it("passes 401/403 through from the provider instead of flattening to 502", () => {
    expect(provider).toContain("isAuthorizationFailureStatus(response.status)");
  });

  it("demotes the stored authorization and asks the organizer to authorize again", () => {
    expect(functions).toContain("markNeedsReauthorization");
    expect(functions).toContain("PROVISIONING_MESSAGES.reauthorize");
    expect(lichessServer).toContain('.update({ scopes: ""');
    expect(hasOrganizerScope("")).toBe(false);
  });

  it("writes no external id and starts no second creation on that path", () => {
    const branch = functions.slice(functions.indexOf("markNeedsReauthorization"));
    expect(branch).toContain(
      'markFailed(context.supabase, integrationId, "authorization_rejected")',
    );
    expect(branch.slice(0, 400)).not.toContain("createArenaTournament(");
  });
});

describe("4. An authorized organizer reaches the Create button", () => {
  it("derives authorization server-side, not from a frontend flag", () => {
    expect(functions).toContain("authorizationComplete: authorized");
    expect(functions).toContain("hasOrganizerScope");
    expect(card).toContain("view.authorizationComplete");
  });

  it("shows the three documented states in order", () => {
    expect(PROVISIONING_LABELS.authorizationRequired).toBe("Authorization required");
    expect(PROVISIONING_LABELS.authorizationComplete).toBe("✓ Authorization complete");
    expect(PROVISIONING_LABELS.tournamentCreated).toBe("✓ Tournament created");
    expect(card).toContain("PROVISIONING_LABELS.authorize");
    expect(card).toContain("PROVISIONING_LABELS.create");
    expect(card).toContain("PROVISIONING_LABELS.open");
  });

  it("shows no raw payloads, tokens or stack traces", () => {
    expect(card).not.toContain("JSON.stringify");
    expect(card).not.toContain("access_token");
    expect(card).not.toContain("Bearer");
    expect(card).not.toContain(".stack");
  });
});

describe("5-8. Creation, failure and idempotency", () => {
  it("persists the external id only after Lichess confirms it", () => {
    const save = functions.indexOf('status: "linked"');
    expect(save).toBeGreaterThan(functions.indexOf("createArenaTournament(token"));
    expect(functions).toContain("external_tournament_id: created.externalId");
  });

  it("writes no integration row claiming success when the call fails", () => {
    expect(functions).toContain('markFailed(context.supabase, integrationId, "provider_rejected")');
    expect(functions).toContain('status: "failed"');
  });

  it("reuses an existing mapping instead of creating twice", () => {
    const linked = {
      status: "linked",
      external_tournament_id: "abc12345",
      updated_at: new Date().toISOString(),
    };
    expect(decideProvisioning(linked).action).toBe("reuse");
  });

  it("blocks a concurrent second tab while a claim is in flight", () => {
    const linking = {
      status: "linking",
      external_tournament_id: null,
      updated_at: new Date().toISOString(),
    };
    expect(decideProvisioning(linking).action).toBe("in_progress");
    expect(PROVISIONING_MESSAGES.inProgress).toContain("already running");
  });

  it("does not blindly recreate after an ambiguous save failure", () => {
    expect(functions).toContain("save_failed_after_create");
    expect(functions).toContain("contact support before retrying");
  });
});

describe("9-10. Boundaries", () => {
  it("scopes every write to the caller's own authenticated identity", () => {
    expect(functions).toContain("requireSupabaseAuth");
    expect(functions).toContain("context.userId");
    expect(functions).toContain("context.supabase");
    expect(functions).not.toContain("supabaseAdmin");
  });

  it("leaves offline tournaments untouched", () => {
    expect(functions).toContain('tournament.mode !== "online"');
    expect(card).toContain("!view.online");
  });

  it("implements no Swiss creation path in the fix", () => {
    expect(card).not.toContain("createSwissTournament");
    expect(functions).toContain("SWISS_BLOCKED_MESSAGE");
  });

  it("adds no board, streaming or polling code", () => {
    for (const source of [functions, card, provider, callback]) {
      expect(source).not.toMatch(/board\/game|api\/stream|setInterval/i);
    }
  });

  it("keeps the Phase 3 organizer path free of player enrollment", () => {
    // The callback is shared infrastructure: since Phase 4 it also recognises
    // the player's own `team:write` purpose. The organizer path itself still
    // enrolls nobody.
    for (const source of [functions, card, provider]) {
      expect(source).not.toMatch(/enroll/i);
    }
  });
});
