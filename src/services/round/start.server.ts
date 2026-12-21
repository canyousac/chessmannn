import type { SupabaseClient } from "@supabase/supabase-js";
import { syncTournamentLifecycle } from "@/services/tournament/lifecycle.server";

type StartRound = { id: string; tournament_id: string; round_number: number };

/** Manual and automatic callers race on one conditional status transition. */
export async function transitionRoundToStarted(
  supabase: SupabaseClient,
  round: StartRound,
  dueBefore?: string,
): Promise<boolean> {
  let query = supabase
    .from("rounds")
    .update({ status: "in_progress" })
    .eq("id", round.id)
    .eq("status", "paired")
    .not("published_at", "is", null);
  if (dueBefore) query = query.lte("auto_start_at", dueBefore);
  const { data, error } = await query.select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) return false;

  const { error: tournamentError } = await supabase
    .from("tournaments")
    .update({ current_round: round.round_number })
    .eq("id", round.tournament_id);
  if (tournamentError) throw new Error(tournamentError.message);
  await syncTournamentLifecycle(supabase, round.tournament_id);
  return true;
}

export async function startDueRounds(
  supabase: SupabaseClient,
  tournamentId?: string,
  authorize?: (roundId: string) => Promise<void>,
): Promise<number> {
  const now = new Date().toISOString();
  let query = supabase
    .from("rounds")
    .select("id, tournament_id, round_number")
    .eq("status", "paired")
    .not("published_at", "is", null)
    .lte("auto_start_at", now)
    .order("auto_start_at", { ascending: true })
    .limit(50);
  if (tournamentId) query = query.eq("tournament_id", tournamentId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  let started = 0;
  for (const round of (data ?? []) as StartRound[]) {
    try {
      if (authorize) await authorize(round.id);
      if (await transitionRoundToStarted(supabase, round, now)) started += 1;
    } catch (error) {
      console.warn(
        "[round-auto-start] skipped",
        round.id,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return started;
}
