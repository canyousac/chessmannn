// Online Tournaments, Phase 1 — Lichess connection server functions.
//
// Every function here is authenticated: the ChessManager account is taken from
// the verified bearer token (`requireSupabaseAuth`), never from client input,
// so one player can neither read nor change another player's connection.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import { buildLichessAuthorizeUrl } from "@/lib/lichess/oauth";
import { LICHESS_ORGANIZER_SCOPE_PARAM } from "@/lib/lichess/provisioning";
import { LICHESS_TEAM_MEMBER_SCOPE_PARAM } from "@/lib/lichess/enrollment";

/** Safe projection: the token is never part of the client-visible shape. */
export interface LichessConnectionView {
  connected: boolean;
  lichessUsername: string | null;
  lichessUserId: string | null;
  connectedAt: string | null;
}

const DISCONNECTED: LichessConnectionView = {
  connected: false,
  lichessUsername: null,
  lichessUserId: null,
  connectedAt: null,
};

/** The caller's own Lichess connection (RLS: `profile_id = auth.uid()`). */
export const getMyLichessConnection = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<LichessConnectionView> => {
    const { data } = await context.supabase
      .from("player_lichess_accounts")
      .select("lichess_user_id, lichess_username, connection_status, connected_at")
      .eq("profile_id", context.userId)
      .maybeSingle();
    if (!data || data.connection_status !== "connected") return DISCONNECTED;
    return {
      connected: true,
      lichessUsername: (data.lichess_username as string | null) ?? null,
      lichessUserId: (data.lichess_user_id as string | null) ?? null,
      connectedAt: (data.connected_at as string | null) ?? null,
    };
  });

/**
 * Starts the OAuth flow: mints state + PKCE verifier server-side, stores them
 * against the signed-in account and returns only the Lichess URL to visit.
 */
export const startLichessConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  /**
   * `purpose` decides which grant is requested:
   *   "identity"  (default, Phase 1) — no scopes at all;
   *   "organizer" (Phase 3)          — adds `tournament:write` so the signed-in
   *                                    organizer can create tournaments.
   *   "team"      (Phase 4)          — adds `team:write` so the signed-in
   *                                    PLAYER can join the ChessManager
   *                                    Lichess team with their own account.
   * Players connecting an account are never silently upgraded: the organizer
   * grant is only ever requested from the organizer's own explicit action.
   */
  .inputValidator((input?: { purpose?: "identity" | "organizer" | "team" }) => ({
    purpose:
      input?.purpose === "organizer"
        ? ("organizer" as const)
        : input?.purpose === "team"
          ? ("team" as const)
          : ("identity" as const),
  }))
  .handler(async ({ data, context }): Promise<{ authorizeUrl: string }> => {
    const {
      createOAuthState,
      createPkcePair,
      lichessClientId,
      lichessRedirectUri,
      purgeExpiredAuthorizations,
      savePendingAuthorization,
    } = await import("./lichess.server");

    void purgeExpiredAuthorizations();

    const redirectUri = lichessRedirectUri();
    const state = createOAuthState(data.purpose);
    const { verifier, challenge } = await createPkcePair();

    await savePendingAuthorization({
      state,
      profileId: context.userId,
      codeVerifier: verifier,
      redirectUri,
    });

    return {
      authorizeUrl: buildLichessAuthorizeUrl({
        clientId: lichessClientId(),
        redirectUri,
        state,
        codeChallenge: challenge,
        ...(data.purpose === "organizer" ? { scope: LICHESS_ORGANIZER_SCOPE_PARAM } : {}),
        ...(data.purpose === "team" ? { scope: LICHESS_TEAM_MEMBER_SCOPE_PARAM } : {}),
      }),
    };
  });

/** Removes the caller's own connection and revokes the token on Lichess. */
export const disconnectLichess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ disconnected: true }> => {
    const { data } = await context.supabase
      .from("player_lichess_accounts")
      .select("id")
      .eq("profile_id", context.userId)
      .maybeSingle();

    if (data) {
      const { decryptStoredToken, revokeLichessToken } = await import("./lichess.server");
      const token = await decryptStoredToken(context.userId);
      if (token) await revokeLichessToken(token);

      // Ownership is enforced twice: by the filter and by the RLS delete policy.
      const { error } = await context.supabase
        .from("player_lichess_accounts")
        .delete()
        .eq("profile_id", context.userId);
      if (error) {
        throw serverError("We couldn't disconnect your Lichess account. Please try again.", 503);
      }
    }
    return { disconnected: true };
  });
