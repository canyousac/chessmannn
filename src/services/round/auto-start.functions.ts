import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  authorizeRoundOperation,
  authorizeTournamentOperation,
} from "@/services/academy/operation-guard";
import { roundIdSchema, tournamentIdSchema } from "./rounds.schema";
import { roundStartDeadline, scheduleRoundStartSchema } from "./auto-start";
import { startDueRounds } from "./start.server";

export interface RoundAutoStartState {
  server_now: string;
  started: number;
  pending: Array<{ round_id: string; round_number: number; auto_start_at: string }>;
}

export const scheduleRoundStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => scheduleRoundStartSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeRoundOperation(context, data.round_id, "rounds.start");
    const { data: round, error } = await context.supabase
      .from("rounds")
      .select("published_at")
      .eq("id", data.round_id)
      .eq("status", "paired")
      .not("published_at", "is", null)
      .single();
    if (error || !round?.published_at) throw new Error("Only a published round can be scheduled.");
    const auto_start_at = roundStartDeadline(round.published_at as string, data.minutes);
    const { data: updated, error: updateError } = await context.supabase
      .from("rounds")
      .update({ auto_start_at })
      .eq("id", data.round_id)
      .eq("status", "paired")
      .eq("published_at", round.published_at)
      .select("id");
    if (updateError) throw new Error(updateError.message);
    if (!updated?.length) throw new Error("The round has changed. Refresh and try again.");
    return { auto_start_at };
  });

export const cancelRoundAutoStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => roundIdSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeRoundOperation(context, data.round_id, "rounds.start");
    const { error } = await context.supabase
      .from("rounds")
      .update({ auto_start_at: null })
      .eq("id", data.round_id)
      .eq("status", "paired");
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const reconcileRoundAutoStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<RoundAutoStartState> => {
    await authorizeTournamentOperation(context, data.tournament_id, "rounds.start");
    const started = await startDueRounds(context.supabase, data.tournament_id, async (id) => {
      await authorizeRoundOperation(context, id, "rounds.start");
    });
    const { data: rows, error } = await context.supabase
      .from("rounds")
      .select("id, round_number, auto_start_at")
      .eq("tournament_id", data.tournament_id)
      .eq("status", "paired")
      .not("published_at", "is", null)
      .not("auto_start_at", "is", null);
    if (error) throw new Error(error.message);
    return {
      server_now: new Date().toISOString(),
      started,
      pending: (rows ?? []).map((r) => ({
        round_id: r.id as string,
        round_number: r.round_number as number,
        auto_start_at: r.auto_start_at as string,
      })),
    };
  });
