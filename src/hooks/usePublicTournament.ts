import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import type { CrossTable } from "@/services/crosstable/crossTable.functions";
import {
  publicTournamentKey,
  publicTournamentQueryOptions,
} from "@/services/public/public.queries";
import type { PublicStandings, PublicTournamentSnapshot } from "@/services/public/public.types";
import { pollIntervalFor } from "@/lib/realtime/channel-plan";
import { useTournamentRealtime } from "./useTournamentRealtime";

export interface PublicTournamentView {
  snapshot: PublicTournamentSnapshot | undefined;
  /** Valid slug, but the organizer has taken the tournament page offline. */
  offline: boolean;
  standings: PublicStandings | undefined;
  crossTable: CrossTable | undefined;
  isLoading: boolean;
  error: Error | null;
  live: boolean;
}

/**
 * One read per tournament. Standings and the cross table arrive already
 * derived by the unchanged engines on the server (ADR-0003) — never fetched
 * separately and never persisted.
 */
export function usePublicTournament(slug: string): PublicTournamentView {
  const query = useSuspenseQuery(publicTournamentQueryOptions(slug));
  const result = query.data;
  const snapshot = result?.state === "online" ? result.snapshot : undefined;

  const { connected } = useTournamentRealtime({
    tournamentId: snapshot?.tournament.id,
    status: snapshot?.tournament.status,
    queryKey: publicTournamentKey(slug),
  });

  const refetchInterval = snapshot
    ? pollIntervalFor(snapshot.tournament.status, connected)
    : (false as const);
  useQuery({
    ...publicTournamentQueryOptions(slug),
    refetchInterval,
    enabled: refetchInterval !== false,
  });

  return {
    snapshot,
    offline: result?.state === "offline",
    standings: snapshot?.standings,
    crossTable: snapshot?.crossTable,
    isLoading: false,
    error: (query.error as Error | null) ?? null,
    live: connected,
  };
}
