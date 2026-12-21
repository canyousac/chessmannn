import { queryOptions } from "@tanstack/react-query";
import { getParticipationOverview } from "./dashboard.functions";
import type { DashboardPeriod, ParticipationOverview } from "./dashboard.types";

/** Root key for every dashboard query — mutations invalidate this prefix. */
export const DASHBOARD_QUERY_KEY = ["dashboard"] as const;

/** Viewer timezone, so month buckets follow the local calendar. */
function viewerTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export function participationQueryOptions(period: DashboardPeriod) {
  const timeZone = viewerTimeZone();
  return queryOptions<ParticipationOverview>({
    queryKey: ["dashboard", "participation", period, timeZone ?? "UTC"] as const,
    queryFn: () => getParticipationOverview({ data: { period, timeZone } }),
    staleTime: 30_000,
  });
}
