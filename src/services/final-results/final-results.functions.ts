import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import { finalResultsQuerySchema } from "./final-results.schema";
import { deriveFinalResults } from "./final-results.helpers";
import {
  loadStandingsRows,
  loadTournamentPlayoff,
  loadTournamentStatus,
} from "./final-results.repo";
import { readPlayoffRequirement } from "@/services/playoffs/playoff-requirement.repo";
import type { FinalResults } from "./final-results.types";

/**
 * Final Results server function (Phase 14.1, ADR-0019). Thin wrapper: it reads
 * the frozen standings and the playoff bracket, then calls the pure engine.
 * Nothing is written — Final Results are never persisted.
 */
export const getFinalResults = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => finalResultsQuerySchema.parse(data))
  .handler(async ({ data, context }): Promise<FinalResults> => {
    await authorizeTournamentOperation(context, data.tournament_id, "results.read");
    const supabase = context.supabase;
    const [rows, playoff, tournamentStatus, requirement] = await Promise.all([
      loadStandingsRows(supabase, data.tournament_id),
      loadTournamentPlayoff(supabase, data.tournament_id),
      loadTournamentStatus(supabase, data.tournament_id),
      readPlayoffRequirement(supabase, data.tournament_id),
    ]);
    return deriveFinalResults(rows, playoff, {
      tournament_status: tournamentStatus,
      playoff_configuration_review:
        requirement.evaluation.status === "CONFIGURATION_REVIEW_REQUIRED",
    });
  });
