/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Shared round-completion transition used by manual "Complete round",
 * "Complete now" and deadline reconciliation. The status flip is a
 * conditional update (`status = 'in_progress'`), so concurrent callers race
 * on one row and exactly one wins; only the winner advances the tournament,
 * writes the audit row and runs the lifecycle sync.
 */
import { syncTournamentLifecycle } from "@/services/tournament/lifecycle.server";

type AnySupabase = { from: (table: string) => any; rpc: (fn: string, args: any) => any };

export interface CompletionOutcome {
  completed: boolean;
}

export async function transitionRoundToCompleted(
  supabase: AnySupabase,
  round: { id: string; tournament_id: string; round_number: number },
  opts: { trigger: "manual" | "auto"; dueBefore?: string } = { trigger: "manual" },
): Promise<CompletionOutcome> {
  let q = supabase
    .from("rounds")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", round.id)
    .eq("status", "in_progress");
  if (opts.dueBefore) q = q.lte("auto_complete_at", opts.dueBefore);
  const { data: updated, error } = await q.select("id");
  if (error) throw new Error(error.message);
  if (!updated || (updated as unknown[]).length === 0) return { completed: false };

  const { error: tErr } = await supabase
    .from("tournaments")
    .update({ current_round: round.round_number })
    .eq("id", round.tournament_id);
  if (tErr) throw new Error(tErr.message);

  const { error: logErr } = await supabase.rpc("log_history_event", {
    _tournament_id: round.tournament_id,
    _event_type: "round_completed",
    _payload: { round_id: round.id, round_number: round.round_number, trigger: opts.trigger },
  });
  if (logErr) console.warn("history_log write failed:", logErr.message);

  await syncTournamentLifecycle(supabase as any, round.tournament_id);
  return { completed: true };
}

/** Reads due rounds and completes each one still eligible. */
export async function completeDueRounds(
  supabase: AnySupabase,
  filter: { tournamentId?: string },
  authorize?: (roundId: string) => Promise<void>,
): Promise<number> {
  const now = new Date().toISOString();
  let q = supabase
    .from("rounds")
    .select("id, tournament_id, round_number")
    .eq("status", "in_progress")
    .not("auto_complete_at", "is", null)
    .lte("auto_complete_at", now)
    .limit(50);
  if (filter.tournamentId) q = q.eq("tournament_id", filter.tournamentId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);

  let count = 0;
  for (const r of (data ?? []) as Array<{
    id: string;
    tournament_id: string;
    round_number: number;
  }>) {
    try {
      if (authorize) await authorize(r.id);
      // Re-check readiness at transition time; the deadline is cleared by the
      // database whenever a result is removed, so the conditional update on
      // auto_complete_at keeps a just-cancelled round open.
      const { data: ready } = await supabase.rpc("round_ready_for_auto_completion", {
        _round_id: r.id,
      });
      if (ready === false) continue;
      const out = await transitionRoundToCompleted(supabase, r, {
        trigger: "auto",
        dueBefore: now,
      });
      if (out.completed) count += 1;
    } catch (e) {
      console.warn("[round-auto-complete] skipped", r.id, e instanceof Error ? e.message : e);
    }
  }
  return count;
}
