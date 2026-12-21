import { queryOptions } from "@tanstack/react-query";
import { getPublicEventSnapshot } from "./publicEvent.functions";
import type { PublicEventResult } from "./events.types";

export function publicEventKey(slug: string) {
  return ["public-event", slug] as const;
}

export function publicEventQueryOptions(slug: string) {
  return queryOptions<PublicEventResult>({
    queryKey: publicEventKey(slug),
    queryFn: () => getPublicEventSnapshot({ data: { slug } }),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
}
