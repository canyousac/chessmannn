import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getPublicPlayoff } from "@/services/playoffs/publicPlayoff.functions";
import type { PlayoffBundle } from "@/services/playoffs/playoffs.types";

/**
 * Public playoff bracket for a tournament slug. Returns `playoff: null` when
 * the tournament has no playoff, so callers can hide the tab entirely.
 */
export function usePublicPlayoff(slug: string): {
  playoff: PlayoffBundle | null;
  isLoading: boolean;
  error: Error | null;
} {
  const fetchPlayoff = useServerFn(getPublicPlayoff);
  const query = useQuery({
    queryKey: ["public-playoff", slug],
    queryFn: () => fetchPlayoff({ data: { slug } }),
    staleTime: 15_000,
  });
  return {
    playoff: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error instanceof Error ? query.error : null,
  };
}
