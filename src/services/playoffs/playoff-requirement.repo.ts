import type { SupabaseClient } from "@supabase/supabase-js";
import { buildBracket } from "./bracket-builder";
import { loadPlayoffBundle, logPlayoffEvent, writeBracket } from "./playoffs.repo";
import type { PlayoffBundle, PlayoffPurpose, PlayoffType } from "./playoffs.types";
import {
  evaluatePlayoffRequirement,
  playoffRequirementConfigFor,
  type PlayoffRequirementEvaluation,
  type RankedStandingsRow,
} from "./playoff-requirement";
import {
  loadStandingsRows,
  loadTournamentStatus,
} from "@/services/final-results/final-results.repo";

/**
 * Orchestration for Automatic Playoff Requirement Evaluation (ADR-0020).
 *
 * Kept out of the `createServerFn` module so that file stays a thin wrapper
 * (server-function splitting strips handler bodies but keeps module scope).
 * The evaluation itself lives in the pure `playoff-requirement` service; this
 * layer only loads inputs and persists the draft bracket.
 */

export interface PlayoffRequirementSync {
  evaluation: PlayoffRequirementEvaluation;
  playoff: PlayoffBundle | null;
  /** True when this call created the draft bracket. */
  auto_created: boolean;
  /**
   * Set when a playoff is required but its configuration needs organizer
   * review. Mirrors `evaluation.configuration.reason` — never a technical
   * capacity error (Phase 14.3.1).
   */
  blocked_reason: string | null;
}

/**
 * Read-only requirement + configuration state. No writes, so Final Results and
 * other readers can consume it safely.
 */
export async function readPlayoffRequirement(
  supabase: SupabaseClient,
  tournamentId: string,
  now: Date = new Date(),
): Promise<{ evaluation: PlayoffRequirementEvaluation; playoff: PlayoffBundle | null }> {
  const [status, standings, existing] = await Promise.all([
    loadTournamentStatus(supabase, tournamentId),
    loadStandingsRows(supabase, tournamentId),
    loadFirstPlayoff(supabase, tournamentId),
  ]);

  const evaluation = evaluatePlayoffRequirement(
    {
      tournament: { status },
      standings: standings as unknown as RankedStandingsRow[],
      config: playoffRequirementConfigFor(existing),
    },
    now,
  );
  return { evaluation, playoff: existing };
}

async function loadFirstPlayoff(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<PlayoffBundle | null> {
  const { data, error } = await supabase
    .from("playoffs")
    .select("id")
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return loadPlayoffBundle(supabase, (data as { id: string }).id);
}

/** Creates the pending (draft) bracket with the qualified players locked in. */
async function createDraftPlayoff(
  supabase: SupabaseClient,
  tournamentId: string,
  purpose: PlayoffPurpose,
  playerIds: string[],
  reason: string,
  type: PlayoffType,
): Promise<string> {
  const plan = buildBracket(playerIds.length);

  const { data: created, error: cErr } = await supabase
    .from("playoffs")
    .insert({
      tournament_id: tournamentId,
      name: "Championship Playoff",
      type,
      purpose,
      status: "draft",
      bracket_size: plan.bracketSize,
      num_rounds: plan.numRounds,
      notes: reason,
    })
    .select("id")
    .single();
  if (cErr) throw new Error(cErr.message);
  const playoffId = (created as { id: string }).id;

  const { error: ppErr } = await supabase
    .from("playoff_players")
    .insert(playerIds.map((player_id, i) => ({ playoff_id: playoffId, player_id, seed: i + 1 })));
  if (ppErr) throw new Error(ppErr.message);

  await writeBracket(supabase, playoffId, plan, playerIds);
  await logPlayoffEvent(supabase, tournamentId, "playoff_auto_drafted", {
    playoff_id: playoffId,
    purpose,
    players: playerIds.length,
    reason,
  });

  return playoffId;
}

/**
 * Evaluates the playoff requirement for a tournament and, when one is required
 * and none exists, creates the draft bracket. Idempotent: an existing playoff
 * is never modified.
 */
export async function syncPlayoffRequirement(
  supabase: SupabaseClient,
  tournamentId: string,
  now: Date = new Date(),
): Promise<PlayoffRequirementSync> {
  const { evaluation, playoff: existing } = await readPlayoffRequirement(
    supabase,
    tournamentId,
    now,
  );

  if (!evaluation.required || existing) {
    return { evaluation, playoff: existing, auto_created: false, blocked_reason: null };
  }

  // A draft is created only when the configuration is valid. An invalid
  // configuration is a review task for the organizer, not an error.
  if (!evaluation.configurationValid) {
    return {
      evaluation,
      playoff: null,
      auto_created: false,
      blocked_reason: evaluation.configuration.reason,
    };
  }

  const playoffId = await createDraftPlayoff(
    supabase,
    tournamentId,
    evaluation.purpose,
    evaluation.qualifiedPlayers,
    evaluation.reason,
    evaluation.configuration.provider,
  );

  return {
    evaluation,
    playoff: await loadPlayoffBundle(supabase, playoffId),
    auto_created: true,
    blocked_reason: null,
  };
}

/** Moves a pending (draft) playoff into `running` once the organizer starts it. */
export async function startDraftPlayoff(
  supabase: SupabaseClient,
  playoffId: string,
): Promise<PlayoffBundle> {
  const { data, error } = await supabase
    .from("playoffs")
    .select("id, tournament_id, status")
    .eq("id", playoffId)
    .single();
  if (error) throw new Error(error.message);
  const row = data as { id: string; tournament_id: string; status: string };
  if (row.status !== "draft") {
    throw new Error("Only a pending playoff can be started.");
  }

  const { error: uErr } = await supabase
    .from("playoffs")
    .update({ status: "running" })
    .eq("id", playoffId);
  if (uErr) throw new Error(uErr.message);

  await logPlayoffEvent(supabase, row.tournament_id, "playoff_started", { playoff_id: playoffId });
  return loadPlayoffBundle(supabase, playoffId);
}
