import type { TournamentStatus } from "@/services/tournament/tournaments.functions";

export interface RealtimeSubscription {
  schema: "public";
  table: "rounds" | "results";
  event: "*";
  /** PostgREST-style filter, when the table carries a scoping column. */
  filter?: string;
}

export interface RealtimeChannelPlan {
  channelName: string;
  subscriptions: RealtimeSubscription[];
  /** Coalescing window for bursts of result entry, in ms. */
  debounceMs: number;
}

/**
 * Only tournaments that can still change are worth a socket. Draft and
 * registration have no boards; finished/archived are immutable (ADR-0014).
 */
export function isLiveStatus(status: TournamentStatus): boolean {
  return status === "running";
}

/**
 * `rounds` is filtered by tournament_id. `pairings` and `results` have no
 * tournament column, and pairing changes always coincide with a round status
 * change, so only `results` is additionally observed — two subscriptions
 * instead of three, and none at all outside the live window.
 */
export function buildTournamentChannelPlan(tournamentId: string): RealtimeChannelPlan {
  return {
    channelName: `public-tournament:${tournamentId}`,
    subscriptions: [
      { schema: "public", table: "rounds", event: "*", filter: `tournament_id=eq.${tournamentId}` },
      { schema: "public", table: "results", event: "*" },
    ],
    debounceMs: 750,
  };
}

/**
 * Polling is the fallback when Realtime is unavailable (socket blocked, or the
 * tables are not in the realtime publication). Returns `false` when polling
 * should be disabled entirely.
 */
export function pollIntervalFor(
  status: TournamentStatus,
  realtimeConnected: boolean,
  documentVisible = true,
): number | false {
  if (!documentVisible) return false;
  // Before the start the player list still changes (organizer "Add player"),
  // but players have no anon realtime access (PII), so poll the snapshot.
  if (status === "registration") return 10_000;
  if (!isLiveStatus(status)) return false;
  return realtimeConnected ? 60_000 : 15_000;
}
