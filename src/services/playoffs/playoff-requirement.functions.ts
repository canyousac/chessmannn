import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  authorizePlayoffOperation,
  authorizeTournamentOperation,
} from "@/services/academy/operation-guard";
import { playoffIdSchema, playoffQuerySchema } from "./playoffs.schema";
import {
  startDraftPlayoff,
  syncPlayoffRequirement,
  type PlayoffRequirementSync,
} from "./playoff-requirement.repo";
import type { PlayoffBundle } from "./playoffs.types";

/**
 * Automatic Playoff Requirement Evaluation server functions (ADR-0020).
 * Thin wrappers — all logic lives in `playoff-requirement(.repo)`.
 */

/**
 * Evaluates whether the tournament actually requires a playoff and creates the
 * pending bracket when it does. Safe to call repeatedly.
 */
export const evaluatePlayoffRequirementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => playoffQuerySchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayoffRequirementSync> => {
    await authorizeTournamentOperation(context, data.tournament_id, "playoff.evaluate");
    return syncPlayoffRequirement(context.supabase, data.tournament_id);
  });

/** Organizer action: start a pending (draft) playoff. */
export const startPlayoff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => playoffIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayoffBundle> => {
    await authorizePlayoffOperation(context, data.playoff_id, "playoff.start");
    return startDraftPlayoff(context.supabase, data.playoff_id);
  });
