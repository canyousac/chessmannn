import { createServerFn } from "@tanstack/react-start";
import { recordAuditEvent } from "@/services/academy/audit.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  authorizeRoundOperation,
  authorizeTournamentOperation,
} from "@/services/academy/operation-guard";
import { getPairingProvider, type PairingCandidate } from "@/lib/pairing";
import {
  canPublish,
  canStart,
  canUnpublish,
  deriveRoundPhase,
  generateRoundSchema,
  isRoundLocked,
  roundIdSchema,
  savePairingsSchema,
  tournamentIdSchema,
  validatePairingSet,
  type RoundStatus,
} from "./rounds.schema";
import { mapRound, ROUND_SELECT, type RoundDetail } from "./rounds.mappers";
import { buildPairingCandidates, type HistoryRound } from "./pairing-history";
import { isTournamentCompleted } from "@/services/tournament/status";
import { syncTournamentLifecycle } from "@/services/tournament/lifecycle.server";
import { transitionRoundToStarted } from "./start.server";

export type { RoundDetail, PairingRow, PlayerRef } from "./rounds.mappers";
// Result recording and round completion live in dedicated modules (Phase 9).
export { recordResult, bulkRecordResults, clearResult } from "@/services/result/results.functions";
export { completeRound, unlockResults } from "./completion.functions";

export const listRounds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<RoundDetail[]> => {
    await authorizeTournamentOperation(context, data.tournament_id, "rounds.read");
    const { data: rows, error } = await context.supabase
      .from("rounds")
      .select(ROUND_SELECT)
      .eq("tournament_id", data.tournament_id)
      .order("round_number", { ascending: true });
    if (error) throw new Error(error.message);
    return (rows ?? []).map((r) => mapRound(r as unknown as Record<string, unknown>));
  });

export const getRound = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => roundIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<RoundDetail> => {
    await authorizeRoundOperation(context, data.round_id, "rounds.read");
    const { data: row, error } = await context.supabase
      .from("rounds")
      .select(ROUND_SELECT)
      .eq("id", data.round_id)
      .single();
    if (error) throw new Error(error.message);
    return mapRound(row as unknown as Record<string, unknown>);
  });

/**
 * Creates (or regenerates) a round and its pairings. The pairing set comes
 * from the provider registered for the tournament's pairing system; the
 * client never selects or sees the provider.
 */
export const generateRound = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => generateRoundSchema.parse(data))
  .handler(async ({ data, context }): Promise<RoundDetail> => {
    const { membership } = await authorizeTournamentOperation(
      context,
      data.tournament_id,
      "rounds.generate",
    );
    const supabase = context.supabase;

    const { data: tournament, error: tErr } = await supabase
      .from("tournaments")
      .select("id, num_rounds, pairing_system, status")
      .eq("id", data.tournament_id)
      .single();
    if (tErr) throw new Error(tErr.message);
    const t = tournament as { num_rounds: number; pairing_system: string; status: string };
    if (isTournamentCompleted(t.status)) {
      throw new Error("This tournament is closed; rounds can no longer be generated.");
    }

    const { data: existingRounds, error: rErr } = await supabase
      .from("rounds")
      .select("id, round_number, status, published_at")
      .eq("tournament_id", data.tournament_id)
      .order("round_number", { ascending: true });
    if (rErr) throw new Error(rErr.message);
    const rounds = (existingRounds ?? []) as Array<{
      id: string;
      round_number: number;
      status: RoundStatus;
      published_at: string | null;
    }>;

    const roundNumber = data.round_number ?? (rounds.at(-1)?.round_number ?? 0) + 1;
    if (roundNumber > t.num_rounds) {
      throw new Error(`This tournament is configured for ${t.num_rounds} round(s).`);
    }

    const previous = rounds.filter((r) => r.round_number < roundNumber);
    const unfinished = previous.find((r) => r.status !== "completed");
    if (unfinished && !data.round_number) {
      throw new Error(`Round ${unfinished.round_number} must be completed first.`);
    }

    const existing = rounds.find((r) => r.round_number === roundNumber);
    if (existing) {
      if (!data.regenerate) throw new Error(`Round ${roundNumber} already exists.`);
      if (existing.published_at || existing.status !== "paired") {
        throw new Error("Published rounds are locked. Undo publish before regenerating.");
      }
      const { error } = await supabase.from("pairings").delete().eq("round_id", existing.id);
      if (error) throw new Error(error.message);
    }

    const { data: enrolled, error: eErr } = await supabase
      .from("tournament_players")
      .select("player_id, seed, has_received_bye, is_active, player:players(id, name, rating)")
      .eq("tournament_id", data.tournament_id)
      .eq("is_active", true);
    if (eErr) throw new Error(eErr.message);

    // Phase 6.0 Sprint 5 — the ONLY boundary where players enter the pairing
    // engine. The pool is resolved server-side from registrations +
    // registration_checkins; the client never supplies player ids.
    const { loadPairingPool } = await import("./pairing-pool.server");
    const pool = await loadPairingPool(supabase, data.tournament_id);
    const checkedIn = new Set(pool.eligiblePlayerIds);
    if (pool.usesCheckIn && checkedIn.size === 0) {
      const { NO_CHECKED_IN_PLAYERS_MESSAGE } = await import("@/lib/checkin/pairing-pool");
      throw new Error(NO_CHECKED_IN_PLAYERS_MESSAGE);
    }

    const historyPlayers = (enrolled ?? [])
      .map((row) => {
        const r = row as unknown as {
          player_id: string;
          seed: number | null;
          has_received_bye: boolean;
          player: { name: string; rating: number } | { name: string; rating: number }[];
        };
        const p = Array.isArray(r.player) ? r.player[0] : r.player;
        return {
          player_id: r.player_id,
          name: p?.name ?? "Unknown",
          rating: p?.rating ?? 0,
          seed: r.seed,
          has_received_bye: Boolean(r.has_received_bye),
          is_active: true,
        };
      })
      .filter((p) => !pool.usesCheckIn || checkedIn.has(p.player_id));

    // Previous rounds supply score, opponent, colour and bye history. Without
    // them every round would be paired as if it were round 1 (repeat pairings).
    const { data: historyRows, error: hErr } = await supabase
      .from("rounds")
      .select(
        "round_number, pairings(is_bye, white_player_id, black_player_id, results(result_code))",
      )
      .eq("tournament_id", data.tournament_id)
      .lt("round_number", roundNumber)
      .order("round_number", { ascending: true });
    if (hErr) throw new Error(hErr.message);

    const history: HistoryRound[] = (historyRows ?? []).map((row) => {
      const raw = row as unknown as {
        round_number: number;
        pairings: Array<{
          is_bye: boolean;
          white_player_id: string | null;
          black_player_id: string | null;
          results: { result_code: string }[] | { result_code: string } | null;
        }> | null;
      };
      return {
        round_number: raw.round_number,
        pairings: (raw.pairings ?? []).map((p) => {
          const res = Array.isArray(p.results) ? p.results[0] : p.results;
          return {
            white_player_id: p.white_player_id,
            black_player_id: p.black_player_id,
            is_bye: Boolean(p.is_bye),
            result_code: res?.result_code ?? null,
          };
        }),
      };
    });

    const candidates: PairingCandidate[] = buildPairingCandidates(historyPlayers, history);

    if (candidates.length < 2) {
      throw new Error("At least two active players are required to pair a round.");
    }

    const proposal = getPairingProvider(t.pairing_system).generate({
      tournament_id: data.tournament_id,
      round_number: roundNumber,
      candidates,
      allow_repeat_opponents: false,
      total_rounds: t.num_rounds,
    });

    const eligible = new Set(candidates.map((c) => c.player_id));
    const errors = validatePairingSet(proposal.pairings, eligible, { requireFullCoverage: true });
    if (errors.length) throw new Error(errors.join(" "));

    let roundId = existing?.id;
    if (!roundId) {
      const { data: created, error } = await supabase
        .from("rounds")
        .insert({
          tournament_id: data.tournament_id,
          round_number: roundNumber,
          status: "paired",
          bye_player_id: proposal.bye_player_id,
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      roundId = (created as { id: string }).id;
    } else {
      const { error } = await supabase
        .from("rounds")
        .update({ status: "paired", bye_player_id: proposal.bye_player_id })
        .eq("id", roundId);
      if (error) throw new Error(error.message);
    }

    const { error: pErr } = await supabase.from("pairings").insert(
      proposal.pairings.map((p) => ({
        round_id: roundId,
        board_number: p.board_number,
        white_player_id: p.white_player_id,
        black_player_id: p.black_player_id,
        is_bye: p.is_bye,
        is_manual: false,
      })),
    );
    if (pErr) throw new Error(pErr.message);

    const { data: row, error: fErr } = await supabase
      .from("rounds")
      .select(ROUND_SELECT)
      .eq("id", roundId)
      .single();
    if (fErr) throw new Error(fErr.message);
    const detail = mapRound(row as unknown as Record<string, unknown>);

    await recordAuditEvent(supabase, {
      organizationId: membership.academyId,
      action: "round_generated",
      targetTournamentId: data.tournament_id,
      targetType: "round",
      targetId: roundId,
      metadata: { round_number: roundNumber, pairings: proposal.pairings.length },
    });
    return detail;
  });

/**
 * Phase 6.0 Sprint 5 — read-only preview of the checked-in pairing pool so the
 * organizer sees "eligible / not checked in" before confirming Generate Round.
 * The same resolver backs the write path, so the preview can never drift.
 */
export const getRoundEligibility = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeTournamentOperation(context, data.tournament_id, "rounds.read");
    const { loadPairingPool } = await import("./pairing-pool.server");
    const pool = await loadPairingPool(context.supabase, data.tournament_id);
    // Withdrawn enrollments (is_active=false) never enter generateRound, so
    // remove them from the eligible count shown before generating.
    const { data: inactive, error: iErr } = await context.supabase
      .from("tournament_players")
      .select("player_id")
      .eq("tournament_id", data.tournament_id)
      .eq("is_active", false);
    if (iErr) throw new Error(iErr.message);
    const withdrawnIds = new Set(
      (inactive ?? []).map((x) => (x as { player_id: string }).player_id),
    );
    const eligibleIds = pool.eligiblePlayerIds.filter((id) => !withdrawnIds.has(id));
    return {
      uses_check_in: pool.usesCheckIn,
      eligible: pool.usesCheckIn ? eligibleIds.length : 0,
      /** Server-resolved active participant ids (organizer views only). */
      eligible_player_ids: eligibleIds,
      confirmed: pool.confirmedCount,
      not_checked_in: pool.notCheckedInCount,
      withdrawn: withdrawnIds.size,
    };
  });

/** Replaces the whole pairing set of an unpublished round (manual editing). */
export const savePairings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => savePairingsSchema.parse(data))
  .handler(async ({ data, context }): Promise<RoundDetail> => {
    await authorizeRoundOperation(context, data.round_id, "rounds.savePairings");
    const supabase = context.supabase;

    const { data: round, error: rErr } = await supabase
      .from("rounds")
      .select("id, tournament_id, status, published_at, pairings(id)")
      .eq("id", data.round_id)
      .single();
    if (rErr) throw new Error(rErr.message);
    const r = round as unknown as {
      tournament_id: string;
      status: RoundStatus;
      published_at: string | null;
      pairings: { id: string }[];
    };

    const phase = deriveRoundPhase({
      status: r.status,
      published_at: r.published_at,
      pairing_count: r.pairings?.length ?? 0,
      has_manual_edits: false,
    });
    if (isRoundLocked(phase)) {
      throw new Error("Published rounds are locked. Undo publish before editing pairings.");
    }

    const { data: enrolled, error: eErr } = await supabase
      .from("tournament_players")
      .select("player_id")
      .eq("tournament_id", r.tournament_id)
      .eq("is_active", true);
    if (eErr) throw new Error(eErr.message);
    const eligible = new Set((enrolled ?? []).map((x) => (x as { player_id: string }).player_id));

    const errors = validatePairingSet(data.pairings, eligible, { requireFullCoverage: true });
    if (errors.length) throw new Error(errors.join(" "));

    const { error: dErr } = await supabase.from("pairings").delete().eq("round_id", data.round_id);
    if (dErr) throw new Error(dErr.message);

    const { error: iErr } = await supabase.from("pairings").insert(
      data.pairings.map((p) => ({
        round_id: data.round_id,
        board_number: p.board_number,
        white_player_id: p.white_player_id,
        black_player_id: p.is_bye ? null : p.black_player_id,
        is_bye: p.is_bye,
        is_manual: true,
      })),
    );
    if (iErr) throw new Error(iErr.message);

    const byePlayer = data.pairings.find((p) => p.is_bye)?.white_player_id ?? null;
    const { error: uErr } = await supabase
      .from("rounds")
      .update({ status: "paired", bye_player_id: byePlayer })
      .eq("id", data.round_id);
    if (uErr) throw new Error(uErr.message);

    const { data: row, error: fErr } = await supabase
      .from("rounds")
      .select(ROUND_SELECT)
      .eq("id", data.round_id)
      .single();
    if (fErr) throw new Error(fErr.message);
    return mapRound(row as unknown as Record<string, unknown>);
  });

export const publishRound = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => roundIdSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { membership } = await authorizeRoundOperation(context, data.round_id, "rounds.publish");
    const supabase = context.supabase;
    const { data: round, error } = await supabase
      .from("rounds")
      .select("id, tournament_id, round_number, status, published_at, pairings(id)")
      .eq("id", data.round_id)
      .single();
    if (error) throw new Error(error.message);
    const r = round as unknown as {
      tournament_id: string;
      round_number: number;
      status: RoundStatus;
      published_at: string | null;
      pairings: { id: string }[];
    };
    const phase = deriveRoundPhase({
      status: r.status,
      published_at: r.published_at,
      pairing_count: r.pairings?.length ?? 0,
      has_manual_edits: false,
    });
    if (!canPublish(phase)) throw new Error("This round cannot be published in its current state.");

    const { error: uErr } = await supabase
      .from("rounds")
      .update({ published_at: new Date().toISOString() })
      .eq("id", data.round_id);
    if (uErr) throw new Error(uErr.message);

    await recordAuditEvent(supabase, {
      organizationId: membership.academyId,
      action: "round_published",
      targetTournamentId: r.tournament_id,
      targetType: "round",
      targetId: data.round_id,
      metadata: { round_number: r.round_number, pairings: r.pairings?.length ?? 0 },
    });
    // Published pairings mean the tournament has left the registration phase.
    await syncTournamentLifecycle(supabase, r.tournament_id);
    return { ok: true as const };
  });

export const unpublishRound = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => roundIdSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeRoundOperation(context, data.round_id, "rounds.unpublish");
    const supabase = context.supabase;
    const { data: round, error } = await supabase
      .from("rounds")
      .select("id, status, published_at, pairings(id, results(id))")
      .eq("id", data.round_id)
      .single();
    if (error) throw new Error(error.message);
    const r = round as unknown as {
      status: RoundStatus;
      published_at: string | null;
      pairings: { id: string; results: { id: string }[] | { id: string } | null }[];
    };
    const phase = deriveRoundPhase({
      status: r.status,
      published_at: r.published_at,
      pairing_count: r.pairings?.length ?? 0,
      has_manual_edits: false,
    });
    if (!canUnpublish(phase)) throw new Error("Only a published round can be unpublished.");

    const hasResults = (r.pairings ?? []).some((p) =>
      Array.isArray(p.results) ? p.results.length > 0 : Boolean(p.results),
    );
    if (hasResults) throw new Error("Results have been recorded; this round can no longer change.");

    const { error: uErr } = await supabase
      .from("rounds")
      .update({ published_at: null })
      .eq("id", data.round_id)
      .eq("status", "paired");
    if (uErr) throw new Error(uErr.message);
    return { ok: true as const };
  });

export const startRound = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => roundIdSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeRoundOperation(context, data.round_id, "rounds.start");
    const supabase = context.supabase;
    const { data: round, error } = await supabase
      .from("rounds")
      .select("id, tournament_id, round_number, status, published_at, pairings(id)")
      .eq("id", data.round_id)
      .single();
    if (error) throw new Error(error.message);
    const r = round as unknown as {
      tournament_id: string;
      round_number: number;
      status: RoundStatus;
      published_at: string | null;
      pairings: { id: string }[];
    };
    const phase = deriveRoundPhase({
      status: r.status,
      published_at: r.published_at,
      pairing_count: r.pairings?.length ?? 0,
      has_manual_edits: false,
    });
    if (!canStart(phase)) throw new Error("Publish the round before starting it.");

    await transitionRoundToStarted(supabase, { id: data.round_id, ...r });
    return { ok: true as const };
  });

export const deleteRound = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => roundIdSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeRoundOperation(context, data.round_id, "rounds.delete");
    const supabase = context.supabase;
    const { data: round, error } = await supabase
      .from("rounds")
      .select("id, status, published_at, pairings(id)")
      .eq("id", data.round_id)
      .single();
    if (error) throw new Error(error.message);
    const r = round as unknown as {
      status: RoundStatus;
      published_at: string | null;
      pairings: { id: string }[];
    };
    const phase = deriveRoundPhase({
      status: r.status,
      published_at: r.published_at,
      pairing_count: r.pairings?.length ?? 0,
      has_manual_edits: false,
    });
    if (isRoundLocked(phase)) throw new Error("Published rounds cannot be deleted.");

    const { error: dErr } = await supabase.from("rounds").delete().eq("id", data.round_id);
    if (dErr) throw new Error(dErr.message);
    return { ok: true as const };
  });
