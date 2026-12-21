/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Applies the automatic tournament lifecycle at the moments the underlying
 * facts change (a round is paired, published, started or completed; a
 * registration form is published).
 *
 * The rule itself lives in `@/lib/tournaments/lifecycle` and is forward-only.
 * This module just gathers the facts already stored in the database and writes
 * the result when — and only when — the rule asks for a move. Every call is
 * best-effort: a lifecycle write must never fail the organizer's action.
 */

import {
  nextTournamentLifecycleStatus,
  type TournamentLifecycleFacts,
  type TournamentLifecycleStatus,
} from "@/lib/tournaments/lifecycle";

type AnySupabase = {
  from: (table: string) => any;
};

export interface TournamentLifecycleSnapshot {
  storedStatus: string;
  numRounds: number;
  facts: TournamentLifecycleFacts;
}

/**
 * Reads the stored tournament row and derives the lifecycle facts from the
 * database (rounds, published registration form, open playoff). Shared by the
 * automatic sync and the restore action, which re-derives the active state an
 * archived tournament should return to. Returns null when the tournament row
 * cannot be read.
 */
export async function gatherTournamentLifecycleSnapshot(
  supabase: AnySupabase,
  tournamentId: string,
): Promise<TournamentLifecycleSnapshot | null> {
  const { data: tournament, error } = await supabase
    .from("tournaments")
    .select("id, status, num_rounds")
    .eq("id", tournamentId)
    .maybeSingle();
  if (error || !tournament) return null;
  const t = tournament as { status: string; num_rounds: number };

  const { data: rounds } = await supabase
    .from("rounds")
    .select("status")
    .eq("tournament_id", tournamentId);
  const roundRows = (rounds ?? []) as Array<{ status: string }>;
  const roundsStarted = roundRows.filter((r) =>
    ["paired", "in_progress", "completed"].includes(r.status),
  ).length;
  const roundsCompleted = roundRows.filter((r) => r.status === "completed").length;

  // Only asked for when it can matter: a tournament that has not started.
  let hasPublishedRegistrationForm = false;
  if (roundsStarted === 0 && roundsCompleted === 0) {
    const { data: form } = await supabase
      .from("registration_forms")
      .select("id")
      .eq("tournament_id", tournamentId)
      .eq("status", "published")
      .limit(1)
      .maybeSingle();
    hasPublishedRegistrationForm = Boolean(form);
  }

  // A playoff that is still open keeps the tournament running.
  let playoffPending = false;
  if (t.num_rounds > 0 && roundsCompleted >= t.num_rounds) {
    const { data: playoffs } = await supabase
      .from("playoffs")
      .select("status")
      .eq("tournament_id", tournamentId);
    playoffPending = ((playoffs ?? []) as Array<{ status: string }>).some((p) =>
      ["draft", "running"].includes(p.status),
    );
  }

  return {
    storedStatus: t.status,
    numRounds: t.num_rounds,
    facts: {
      storedStatus: t.status,
      numRounds: t.num_rounds,
      roundsStarted,
      roundsCompleted,
      hasPublishedRegistrationForm,
      playoffPending,
    },
  };
}

/**
 * Re-derives and, if warranted, advances `tournaments.status`.
 * Returns the new status when one was written, otherwise null.
 */
export async function syncTournamentLifecycle(
  supabase: AnySupabase,
  tournamentId: string,
): Promise<TournamentLifecycleStatus | null> {
  try {
    const snapshot = await gatherTournamentLifecycleSnapshot(supabase, tournamentId);
    if (!snapshot) return null;

    const next = nextTournamentLifecycleStatus(snapshot.facts);
    if (!next) return null;

    const { error: updateError } = await supabase
      .from("tournaments")
      .update({ status: next })
      .eq("id", tournamentId);
    if (updateError) {
      console.warn("tournament lifecycle write failed:", updateError.message);
      return null;
    }
    return next;
  } catch (cause) {
    console.warn("tournament lifecycle sync skipped:", cause);
    return null;
  }
}
