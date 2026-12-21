import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import { dashboardPeriodSchema } from "./dashboard.schema";
import {
  COUNTED_EVENT_STATUSES,
  COUNTED_TOURNAMENT_STATUSES,
  buildSeries,
  groupByMonth,
  recordMonthKey,
  resolvePeriodRange,
  type DatedRecord,
} from "./dashboard-helpers";
import type { ParticipationOverview } from "./dashboard.types";

/**
 * Monthly participation series + KPIs for the Player Participation card.
 * Players are DISTINCT participants: per month inside the month's set, and the
 * KPI across the whole selected range — the same range the chart draws.
 */
export const getParticipationOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => dashboardPeriodSchema.parse(data))
  .handler(async ({ data, context }): Promise<ParticipationOverview> => {
    const org = await getCurrentOrganization(context);
    const range = resolvePeriodRange(data.period, new Date(), data.timeZone);

    const [eventsRes, tournamentsRes] = await Promise.all([
      context.supabase
        .from("events")
        .select("id, status, start_date, created_at")
        .eq("organization_id", org.id)
        .in("status", [...COUNTED_EVENT_STATUSES]),
      context.supabase
        .from("tournaments")
        .select("id, status, start_date, created_at")
        .eq("organization_id", org.id)
        .in("status", [...COUNTED_TOURNAMENT_STATUSES]),
    ]);
    if (eventsRes.error) throw new Error(eventsRes.error.message);
    if (tournamentsRes.error) throw new Error(tournamentsRes.error.message);

    const eventsByMonth = groupByMonth(
      (eventsRes.data ?? []) as DatedRecord[],
      COUNTED_EVENT_STATUSES,
      range,
      data.timeZone,
    );
    const tournamentsByMonth = groupByMonth(
      (tournamentsRes.data ?? []) as DatedRecord[],
      COUNTED_TOURNAMENT_STATUSES,
      range,
      data.timeZone,
    );

    // Month key per counted tournament, used to attribute roster rows.
    const tournamentMonth = new Map<string, string>();
    for (const [key, ids] of tournamentsByMonth) {
      for (const id of ids) tournamentMonth.set(id, key);
    }
    const countedTournamentIds = [...tournamentMonth.keys()];

    const playersByMonth = new Map<string, Set<string>>();
    const allPlayers = new Set<string>();
    if (countedTournamentIds.length > 0) {
      const { data: roster, error } = await context.supabase
        .from("tournament_players")
        .select("player_id, tournament_id")
        .in("tournament_id", countedTournamentIds);
      if (error) throw new Error(error.message);
      for (const row of (roster ?? []) as { player_id: string; tournament_id: string }[]) {
        const key = tournamentMonth.get(row.tournament_id);
        if (!key) continue;
        const bucket = playersByMonth.get(key) ?? new Set<string>();
        bucket.add(row.player_id);
        playersByMonth.set(key, bucket);
        allPlayers.add(row.player_id);
      }
    }

    const series = buildSeries(range, eventsByMonth, tournamentsByMonth, playersByMonth);

    return {
      totalPlayers: allPlayers.size,
      totalEvents: series.reduce((sum, point) => sum + point.events, 0),
      totalTournaments: series.reduce((sum, point) => sum + point.tournaments, 0),
      series,
    };
  });

/** Re-exported for tests/tooling that need the month attribution rule. */
export { recordMonthKey };
