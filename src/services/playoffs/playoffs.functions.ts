import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  authorizePlayoffMatchOperation,
  authorizePlayoffOperation,
  authorizeTournamentOperation,
} from "@/services/academy/operation-guard";
import { buildBracket } from "./bracket-builder";
import {
  applyMatchPatches,
  assertPlayoffCreatable,
  loadMatchContext,
  loadPlayoffBundle,
  loadPlayoffRow,
  logPlayoffEvent,
  rebuildBracket,
  writeBracket,
} from "./playoffs.repo";
import {
  clearPlayoffResultSchema,
  createPlayoffSchema,
  playoffIdSchema,
  playoffQuerySchema,
  recordPlayoffResultSchema,
  updatePlayoffSchema,
} from "./playoffs.schema";
import type { PlayoffBundle } from "./playoffs.types";
import { applyResult, clearResult } from "./progress-playoff";

/** Reads the playoff for a tournament, or null when none exists yet. */
export const getPlayoff = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => playoffQuerySchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayoffBundle | null> => {
    await authorizeTournamentOperation(context, data.tournament_id, "playoff.read");
    const supabase = context.supabase;
    let query = supabase
      .from("playoffs")
      .select("id")
      .eq("tournament_id", data.tournament_id)
      .order("created_at", { ascending: true })
      .limit(1);
    if (data.purpose) query = query.eq("purpose", data.purpose);
    const { data: row, error } = await query.maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return null;
    return loadPlayoffBundle(supabase, (row as { id: string }).id);
  });

/**
 * Creates a single-elimination bracket for the selected, seeded players. The
 * main tournament must be finished: a playoff breaks a tie the tiebreaks left
 * open, it never runs alongside the Swiss and never edits its results.
 */
export const createPlayoff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => createPlayoffSchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayoffBundle> => {
    await authorizeTournamentOperation(context, data.tournament_id, "playoff.create");
    const supabase = context.supabase;
    await assertPlayoffCreatable(supabase, data.tournament_id, data.player_ids, data.purpose);

    const plan = buildBracket(data.player_ids.length);

    const { data: created, error: cErr } = await supabase
      .from("playoffs")
      .insert({
        tournament_id: data.tournament_id,
        name: data.name ?? "Playoff",
        type: data.type,
        purpose: data.purpose,
        status: "running",
        bracket_size: plan.bracketSize,
        num_rounds: plan.numRounds,
        notes: data.notes ?? null,
      })
      .select("id")
      .single();
    if (cErr) throw new Error(cErr.message);
    const playoffId = (created as { id: string }).id;

    const { error: ppErr } = await supabase.from("playoff_players").insert(
      data.player_ids.map((player_id, i) => ({
        playoff_id: playoffId,
        player_id,
        seed: i + 1,
      })),
    );
    if (ppErr) throw new Error(ppErr.message);

    await writeBracket(supabase, playoffId, plan, data.player_ids);
    await logPlayoffEvent(supabase, data.tournament_id, "playoff_created", {
      playoff_id: playoffId,
      purpose: data.purpose,
      players: data.player_ids.length,
    });

    return loadPlayoffBundle(supabase, playoffId);
  });

/**
 * Records a bracket result and advances the winner into the next slot only.
 * A draw is stored but leaves the match undecided — the organizer replays it.
 */
export const recordPlayoffResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => recordPlayoffResultSchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayoffBundle> => {
    await authorizePlayoffMatchOperation(context, data.match_id, "playoff.recordResult");
    const supabase = context.supabase;
    const ctx = await loadMatchContext(supabase, data.match_id);
    if (ctx.playoff.status === "completed") {
      throw new Error("This playoff is completed; clear the final result to reopen it.");
    }

    const outcome = applyResult(ctx.matches, data.match_id, data.result);
    await applyMatchPatches(supabase, outcome.patches);

    if (outcome.champion_player_id) {
      const { error } = await supabase
        .from("playoffs")
        .update({
          champion_player_id: outcome.champion_player_id,
          status: "completed",
          completed_at: new Date().toISOString(),
        })
        .eq("id", ctx.playoff.id);
      if (error) throw new Error(error.message);
    }

    await logPlayoffEvent(supabase, ctx.playoff.tournament_id, "playoff_result_recorded", {
      playoff_id: ctx.playoff.id,
      match_id: data.match_id,
      result: data.result,
      replay_required: outcome.replayRequired,
    });

    return loadPlayoffBundle(supabase, ctx.playoff.id);
  });

/** Clears a bracket result and rolls the downstream slot back. */
export const clearPlayoffResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => clearPlayoffResultSchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayoffBundle> => {
    await authorizePlayoffMatchOperation(context, data.match_id, "playoff.clearResult");
    const supabase = context.supabase;
    const ctx = await loadMatchContext(supabase, data.match_id);
    await applyMatchPatches(supabase, clearResult(ctx.matches, data.match_id));

    const { error } = await supabase
      .from("playoffs")
      .update({ champion_player_id: null, status: "running", completed_at: null })
      .eq("id", ctx.playoff.id);
    if (error) throw new Error(error.message);

    await logPlayoffEvent(supabase, ctx.playoff.tournament_id, "playoff_result_cleared", {
      playoff_id: ctx.playoff.id,
      match_id: data.match_id,
    });

    return loadPlayoffBundle(supabase, ctx.playoff.id);
  });

/** Rebuilds the bracket from the existing seeds, discarding every result. */
export const resetPlayoff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => playoffIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayoffBundle> => {
    await authorizePlayoffOperation(context, data.playoff_id, "playoff.reset");
    const supabase = context.supabase;
    const playoff = await loadPlayoffRow(supabase, data.playoff_id);
    const plan = await rebuildBracket(supabase, playoff);

    const { error } = await supabase
      .from("playoffs")
      .update({
        status: "running",
        champion_player_id: null,
        completed_at: null,
        bracket_size: plan.bracketSize,
        num_rounds: plan.numRounds,
      })
      .eq("id", playoff.id);
    if (error) throw new Error(error.message);

    await logPlayoffEvent(supabase, playoff.tournament_id, "playoff_reset", {
      playoff_id: playoff.id,
    });
    return loadPlayoffBundle(supabase, playoff.id);
  });

export const updatePlayoff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updatePlayoffSchema.parse(data))
  .handler(async ({ data, context }): Promise<PlayoffBundle> => {
    await authorizePlayoffOperation(context, data.playoff_id, "playoff.update");
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.notes !== undefined) patch.notes = data.notes;
    if (Object.keys(patch).length > 0) {
      const { error } = await context.supabase
        .from("playoffs")
        .update(patch)
        .eq("id", data.playoff_id);
      if (error) throw new Error(error.message);
    }
    return loadPlayoffBundle(context.supabase, data.playoff_id);
  });

/** Deletes the playoff. The tournament, its results and standings are untouched. */
export const deletePlayoff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => playoffIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ deleted: true }> => {
    await authorizePlayoffOperation(context, data.playoff_id, "playoff.delete");
    const supabase = context.supabase;
    const playoff = await loadPlayoffRow(supabase, data.playoff_id);
    const { error } = await supabase.from("playoffs").delete().eq("id", playoff.id);
    if (error) throw new Error(error.message);
    await logPlayoffEvent(supabase, playoff.tournament_id, "playoff_deleted", {
      playoff_id: playoff.id,
    });
    return { deleted: true };
  });
