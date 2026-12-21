// Online Tournaments, Phase 6 correction — Arena pairing presence.
//
// Authorization: `requireSupabaseAuth`, acting ONLY on the caller's own
// account. The browser supplies the ChessManager tournament id and nothing
// else — provider, external tournament id, format, participation, the Lichess
// username and the Lichess token are all resolved server-side. No token, no
// provider payload and no browser-chosen game id ever crosses this boundary.
//
// This is the single renewal entry point. Every Lichess call it makes goes
// through the existing serialized provider queue, and a per-player lock means
// this flow can never issue two concurrent requests for the same player.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { acceptsJoins, participationMatchesExternal } from "@/lib/online/participation";
import {
  PAIRING_RENEWAL_INTERVAL_MS,
  type PairingStopReason,
  type PairingTick,
} from "@/lib/online/pairing";

const tournamentInput = (input: { tournamentId: string }) => {
  if (!input || typeof input.tournamentId !== "string" || !input.tournamentId) {
    throw new Error("A tournament is required.");
  }
  return { tournamentId: input.tournamentId };
};

const stop = (reason: PairingStopReason): PairingTick => ({
  status: "stopped" as const,
  reason,
  gameId: null,
});

const keepWaiting = (started: boolean, renewed: boolean): PairingTick => ({
  status: "waiting" as const,
  nextRenewalInMs: PAIRING_RENEWAL_INTERVAL_MS,
  started,
  renewed,
});

/**
 * One pairing tick for the caller, in this tournament.
 *
 * Renews the Arena `pairMeAsap` intent while the player is genuinely waiting,
 * and tells the caller to stop the moment that is no longer true — a game
 * appeared, the player withdrew, the Arena closed, the grant lapsed, or
 * Lichess rate-limited us.
 *
 * Deliberately does everything in one request: discovery and renewal share a
 * tick, so there is never a second independent timer that could hit Lichess on
 * its own schedule.
 */
export const renewArenaPairing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(tournamentInput)
  .handler(async ({ data, context }): Promise<PairingTick> => {
    const { withRenewalLock } = await import("@/services/online/pairingRenewal.server");

    const tick = await withRenewalLock(context.userId, data.tournamentId, async () => {
      // 1. Participation, from our own records. Withdrawal ends renewal.
      const { data: row } = await context.supabase
        .from("online_tournament_participants")
        .select("state, external_tournament_id")
        .eq("tournament_id", data.tournamentId)
        .eq("profile_id", context.userId)
        .maybeSingle();
      const recordExternalId = (row?.external_tournament_id as string | null) ?? null;
      const participant = (row?.state as string | undefined) ?? "not_joined";
      if (participant === "withdrawn") return stop("withdrawn");
      if (participant !== "joined") return stop("not_joined");

      // 2. Everything else resolves server-side from the caller's own account:
      //    external tournament id, format, and the decrypted token.
      const { authorizePlayer, findTournamentGame } =
        await import("@/services/online/boardGame.server");
      const player = await authorizePlayer(context.supabase, context.userId, data.tournamentId);
      if (player.format !== "arena") return stop("not_arena");

      // Participation from a detached external tournament is history, never a
      // licence to renew a pairing intent in the currently linked Arena.
      if (!participationMatchesExternal(recordExternalId, player.externalTournamentId)) {
        return stop("not_joined");
      }

      // 3. Paired already? The game screen takes over; renewal ends here.
      //    An unreachable provider is not an answer — keep waiting.
      let gameId: string | null = null;
      try {
        gameId = (await findTournamentGame(player))?.gameId ?? null;
      } catch {
        gameId = null;
      }
      if (gameId) return { status: "stopped", reason: "game_found", gameId } as PairingTick;

      // 4. Is the Arena still pairing?
      const { providerFor } = await import("@/services/online/lichessOnlineProvider.server");
      const provider = providerFor("lichess");
      const ref = { externalId: player.externalTournamentId, format: player.format };
      const status = await provider.getStatus(ref);
      if (status?.phase === "finished") return stop("tournament_finished");
      if (status && !acceptsJoins(status.phase)) return stop("tournament_closed");

      // 5. `pairMeAsap` only means anything once the Arena has started. Before
      //    that, waiting costs Lichess nothing — issue no join request at all.
      if (!status || status.phase !== "started") return keepWaiting(false, false);

      // 6. Renew. Calling join again is exactly what the official spec says
      //    extends the waiting period; the provider sends `pairMeAsap=true`.
      const outcome = await provider.join(ref, player.accessToken, { pairMeAsap: true });
      if (!outcome.ok) {
        if (outcome.reason === "rate_limited") return stop("rate_limited");
        if (outcome.reason === "not_authorized") return stop("not_authorized");
        if (outcome.reason === "tournament_closed") return stop("tournament_closed");
        // A transient provider problem is not a reason to abandon the player.
        return keepWaiting(true, false);
      }

      return keepWaiting(true, true);
    });

    // A renewal was already running for this player — do nothing at all.
    return tick ?? { status: "in_flight" as const, nextRenewalInMs: PAIRING_RENEWAL_INTERVAL_MS };
  });
