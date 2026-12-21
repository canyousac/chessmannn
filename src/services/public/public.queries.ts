import { queryOptions } from "@tanstack/react-query";
import { getPublicTournamentSnapshot } from "./publicTournament.functions";
import type { PublicTournamentResult } from "./public.types";

export function publicTournamentKey(slug: string) {
  return ["public-tournament", slug] as const;
}

/**
 * Shared query options. Every public surface (view, print, export) uses this
 * single key so TanStack Query deduplicates the read instead of each tab
 * issuing its own request.
 */
export function publicTournamentQueryOptions(slug: string) {
  return queryOptions<PublicTournamentResult>({
    queryKey: publicTournamentKey(slug),
    queryFn: () => getPublicTournamentSnapshot({ data: { slug } }),
    staleTime: 10_000,
    gcTime: 5 * 60_000,
  });
}
