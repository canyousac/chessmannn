import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeRoundOperation } from "@/services/academy/operation-guard";
import {
  canComplete,
  canUnlockResults,
  deriveRoundPhase,
  isPairingResulted,
  roundIdSchema,
  type RoundStatus,
} from "@/services/round/rounds.schema";
import { transitionRoundToCompleted } from "@/services/round/completion.server";

export { isRoundFullyResulted } from "@/services/round/rounds.schema";

export const unlockResultsSchema = z.object({
  round_id: z.guid(),
  reason: z.string().trim().max(500).optional(),
});

/**
 * Marks a round as completed when every pairing has a valid result and
 * advances the tournament's current_round pointer. Idempotency: a round
 * already in status='completed' will not be re-marked.
 */
export const completeRound = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => roundIdSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeRoundOperation(context, data.round_id, "rounds.complete");
    const supabase = context.supabase;

    const { data: round, error } = await supabase
      .from("rounds")
      .select(
        "id, tournament_id, round_number, status, published_at, " +
          "pairings(id, is_bye, results(id))",
      )
      .eq("id", data.round_id)
      .single();
    if (error) throw new Error(error.message);
    const r = round as unknown as {
      id: string;
      tournament_id: string;
      round_number: number;
      status: RoundStatus;
      published_at: string | null;
      pairings: Array<{
        id: string;
        is_bye: boolean;
        results: { id: string }[] | { id: string } | null;
      }>;
    };

    if (r.status === "completed") {
      throw new Error("This round is already completed.");
    }
    const phase = deriveRoundPhase({
      status: r.status,
      published_at: r.published_at,
      pairing_count: r.pairings?.length ?? 0,
      has_manual_edits: false,
    });
    if (!canComplete(phase)) {
      throw new Error("Only a round in progress can be completed.");
    }

    // A BYE board is automatically completed (1-0) and needs no result row.
    const missing = (r.pairings ?? []).filter(
      (p) =>
        !isPairingResulted({
          is_bye: p.is_bye,
          result: Array.isArray(p.results) ? (p.results[0] ?? null) : p.results,
        }),
    );
    if (missing.length) {
      throw new Error(`${missing.length} board(s) still need a result.`);
    }

    // Conditional transition: concurrent "Complete" clicks or a deadline
    // reconciliation racing this call produce exactly one completion.
    const outcome = await transitionRoundToCompleted(supabase, r, { trigger: "manual" });
    if (!outcome.completed) throw new Error("This round is already completed.");

    return { ok: true as const };
  });

/**
 * Result correction (Bug Fix Sprint): reopens a completed round so an
 * arbiter can fix a mis-entered result. The round returns to
 * `in_progress`, `completed_at` is cleared, and the tournament's
 * `current_round` pointer rolls back to the previous round. Every unlock
 * is audited in `history_log`.
 */
export const unlockResults = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => unlockResultsSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeRoundOperation(context, data.round_id, "rounds.unlock");
    const supabase = context.supabase;

    const { data: round, error } = await supabase
      .from("rounds")
      .select("id, tournament_id, round_number, status, published_at, pairings(id)")
      .eq("id", data.round_id)
      .single();
    if (error) throw new Error(error.message);
    const r = round as unknown as {
      id: string;
      tournament_id: string;
      round_number: number;
      status: RoundStatus;
      published_at: string | null;
      pairings: Array<{ id: string }>;
    };

    const phase = deriveRoundPhase({
      status: r.status,
      published_at: r.published_at,
      pairing_count: r.pairings?.length ?? 0,
      has_manual_edits: false,
    });
    if (!canUnlockResults(phase)) {
      throw new Error("Only a completed round can be unlocked.");
    }

    // A later round must not already be under way.
    const { data: later, error: lErr } = await supabase
      .from("rounds")
      .select("id, round_number, status")
      .eq("tournament_id", r.tournament_id)
      .gt("round_number", r.round_number)
      .neq("status", "pending")
      .limit(1);
    if (lErr) throw new Error(lErr.message);
    if ((later ?? []).length > 0) {
      throw new Error("A later round already exists; unlock it first.");
    }

    const { error: uErr } = await supabase
      .from("rounds")
      .update({ status: "in_progress", completed_at: null })
      .eq("id", data.round_id);
    if (uErr) throw new Error(uErr.message);

    const { error: tErr } = await supabase
      .from("tournaments")
      .update({ current_round: Math.max(0, r.round_number - 1) })
      .eq("id", r.tournament_id);
    if (tErr) throw new Error(tErr.message);

    const { error: logErr } = await supabase.rpc("log_history_event", {
      _tournament_id: r.tournament_id,
      _event_type: "round_results_unlocked",
      _payload: {
        round_id: r.id,
        round_number: r.round_number,
        reason: data.reason ?? null,
        unlocked_by: context.userId,
      },
    });
    if (logErr) console.warn("history_log write failed:", logErr.message);

    return { ok: true as const };
  });
