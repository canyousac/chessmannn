// Online Tournaments, Phase 1 — Lichess OAuth callback.
//
// Public route because Lichess (not a signed-in browser session) drives the
// redirect. It authenticates itself: the ChessManager account comes from the
// single-use pending authorization row that was created server-side when the
// signed-in player started the flow, so the callback can never attach a
// Lichess identity to a different player.
//
// The response is always a redirect back to Settings carrying a coarse
// outcome only — no codes, no tokens, no provider error payloads.

import { createFileRoute } from "@tanstack/react-router";

import {
  buildLichessReturnUrl,
  decodeOAuthStatePurpose,
  LICHESS_SCOPE_PARAM,
  type LichessCallbackOutcome,
} from "@/lib/lichess/oauth";
import { LICHESS_ORGANIZER_SCOPE_PARAM } from "@/lib/lichess/provisioning";
import { LICHESS_TEAM_MEMBER_SCOPE_PARAM } from "@/lib/lichess/enrollment";
import {
  LICHESS_PLAY_SCOPE_PARAM,
  LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM,
} from "@/lib/online/participation";
import { LICHESS_BOARD_WITH_TOURNAMENT_SCOPE_PARAM } from "@/lib/online/board";
import { resolveAppBaseUrl } from "@/lib/notifications/app-base-url.server";

function redirectHome(request: Request, outcome: LichessCallbackOutcome): Response {
  const origin = resolveAppBaseUrl() ?? new URL(request.url).origin;
  return new Response(null, {
    status: 302,
    headers: { location: buildLichessReturnUrl(origin, outcome), "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/api/public/lichess/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const state = url.searchParams.get("state") ?? "";
        const code = url.searchParams.get("code") ?? "";
        const error = url.searchParams.get("error") ?? "";

        const {
          consumePendingAuthorization,
          exchangeCodeForToken,
          fetchLichessIdentity,
          saveLichessConnection,
        } = await import("@/services/lichess/lichess.server");

        // The state row is consumed (deleted) on every callback, so a cancelled
        // or replayed flow leaves nothing behind.
        const pending = state ? await consumePendingAuthorization(state) : null;

        if (error) {
          return redirectHome(request, error === "access_denied" ? "cancelled" : "error");
        }
        if (!pending || !code) return redirectHome(request, "error");

        try {
          const { accessToken, scopes } = await exchangeCodeForToken({
            code,
            codeVerifier: pending.codeVerifier,
            redirectUri: pending.redirectUri,
          });
          const identity = await fetchLichessIdentity(accessToken);
          // Lichess reports NO granted-scope information on this callback, and
          // its token response may omit `scope` too. The authorization-success
          // signal is therefore: this callback completed, for this server-side
          // pending row, which asked for these scopes. Identity still comes
          // only from the pending row, never from the URL.
          const purpose = decodeOAuthStatePurpose(state);
          const REQUESTED_SCOPES: Record<typeof purpose, string> = {
            organizer: LICHESS_ORGANIZER_SCOPE_PARAM,
            team: LICHESS_TEAM_MEMBER_SCOPE_PARAM,
            // Phase 5 player grants are format aware: Arena asks only for
            // tournament participation, Swiss adds team membership only when
            // the player still has to join the team.
            play: LICHESS_PLAY_SCOPE_PARAM,
            play_team: LICHESS_PLAY_WITH_TEAM_SCOPE_PARAM,
            // Phase 6: playing is a separate grant. `tournament:write` rides
            // along because re-authorizing replaces the player's token.
            board: LICHESS_BOARD_WITH_TOURNAMENT_SCOPE_PARAM,
            identity: LICHESS_SCOPE_PARAM,
          };
          const requestedScopes = REQUESTED_SCOPES[purpose];
          await saveLichessConnection({
            profileId: pending.profileId,
            identity,
            accessToken,
            scopes,
            requestedScopes,
          });
          return redirectHome(request, "connected");
        } catch {
          // Provider details stay server-side; the player sees plain wording.
          return redirectHome(request, "error");
        }
      },
    },
  },
});
