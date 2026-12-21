import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  authorizeRoundOperation,
  authorizeTournamentOperation,
} from "@/services/academy/operation-guard";
import { completeDueRounds } from "@/services/round/completion.server";

export interface RoundAutoCompletionState {
  /** Server clock, so the browser countdown never trusts the local clock. */
  server_now: string;
  /** Rounds completed by this reconciliation pass. */
  completed: number;
  pending: Array<{ round_id: string; round_number: number; auto_complete_at: string }>;
}

/**
 * Reconciles overdue deadlines for one tournament, then returns the pending
 * deadlines. Called whenever the organizer's round screen loads or polls, so
 * a deadline that passed while the browser was closed completes on return.
 */
export const reconcileRoundAutoCompletion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ tournament_id: z.guid() }).parse(data))
  .handler(async ({ data, context }): Promise<RoundAutoCompletionState> => {
    await authorizeTournamentOperation(context, data.tournament_id, "rounds.complete");
    const supabase = context.supabase;

    const completed = await completeDueRounds(
      supabase,
      { tournamentId: data.tournament_id },
      (id) => authorizeRoundOperation(context, id, "rounds.complete").then(() => undefined),
    );

    const { data: rows, error } = await supabase
      .from("rounds")
      .select("id, round_number, auto_complete_at")
      .eq("tournament_id", data.tournament_id)
      .eq("status", "in_progress")
      .not("auto_complete_at", "is", null);
    if (error) throw new Error(error.message);

    return {
      server_now: new Date().toISOString(),
      completed,
      pending: (
        (rows ?? []) as Array<{ id: string; round_number: number; auto_complete_at: string }>
      ).map((r) => ({
        round_id: r.id,
        round_number: r.round_number,
        auto_complete_at: r.auto_complete_at,
      })),
    };
  });

/** "Keep editing": cancels the pending deadline; the round stays in progress. */
export const cancelRoundAutoCompletion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ round_id: z.guid() }).parse(data))
  .handler(async ({ data, context }) => {
    await authorizeRoundOperation(context, data.round_id, "rounds.complete");
    const { error } = await context.supabase
      .from("rounds")
      .update({ auto_complete_at: null })
      .eq("id", data.round_id)
      .eq("status", "in_progress");
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
