import { createServerFn } from "@tanstack/react-start";
import { recordAuditEvent } from "@/services/academy/audit.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  authorizePairingOperation,
  authorizeRoundOperation,
} from "@/services/academy/operation-guard";
import {
  canEnterResults,
  deriveRoundPhase,
  whiteScoreFor,
  type RoundStatus,
} from "@/services/round/rounds.schema";
import {
  bulkRecordResultsSchema,
  clearResultSchema,
  recordResultSchema,
  validateResultForPairing,
  type PairingShape,
} from "./results.schema";

type PairingWithRound = PairingShape & {
  round: {
    id: string;
    tournament_id: string;
    round_number: number;
    status: RoundStatus;
    published_at: string | null;
  };
};

async function loadPairing(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  pairing_id: string,
): Promise<PairingWithRound> {
  const { data, error } = await supabase
    .from("pairings")
    .select(
      "id, is_bye, white_player_id, black_player_id, " +
        "round:rounds(id, tournament_id, round_number, status, published_at)",
    )
    .eq("id", pairing_id)
    .single();
  if (error) throw new Error(error.message);
  const raw = data as unknown as {
    id: string;
    is_bye: boolean;
    white_player_id: string | null;
    black_player_id: string | null;
    round:
      | {
          id: string;
          tournament_id: string;
          round_number: number;
          status: RoundStatus;
          published_at: string | null;
        }
      | Array<{
          id: string;
          tournament_id: string;
          round_number: number;
          status: RoundStatus;
          published_at: string | null;
        }>;
  };
  const round = Array.isArray(raw.round) ? raw.round[0] : raw.round;
  if (!round) throw new Error("Pairing has no parent round.");
  return {
    id: raw.id,
    is_bye: raw.is_bye,
    white_player_id: raw.white_player_id,
    black_player_id: raw.black_player_id,
    round,
  };
}

function assertRoundAcceptsResults(round: PairingWithRound["round"]): void {
  if (!round.published_at) {
    throw new Error("Only published rounds accept results.");
  }
  const phase = deriveRoundPhase({
    status: round.status,
    published_at: round.published_at,
    pairing_count: 1,
    has_manual_edits: false,
  });
  if (phase === "completed") {
    throw new Error("This round is completed; results are locked.");
  }
  if (!canEnterResults(phase)) {
    throw new Error("Start the round before entering results.");
  }
}

async function logEvent(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  tournament_id: string,
  event_type: string,
  payload: Record<string, unknown>,
): Promise<void> {
  // history_log is service-role-only; go through the SECURITY DEFINER helper.
  const { error } = await supabase.rpc("log_history_event", {
    _tournament_id: tournament_id,
    _event_type: event_type,
    _payload: payload,
  });
  // Audit failures should never break the primary write.
  if (error) console.warn("history_log write failed:", error.message);
}

/**
 * Records or updates a single result. Idempotent per pairing thanks to the
 * unique(pairing_id) constraint on `results`.
 */
export const recordResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => recordResultSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { membership } = await authorizePairingOperation(
      context,
      data.pairing_id,
      "results.record",
    );
    const supabase = context.supabase;
    const pairing = await loadPairing(supabase, data.pairing_id);
    assertRoundAcceptsResults(pairing.round);

    const invalid = validateResultForPairing(pairing, data.result_code);
    if (invalid) throw new Error(invalid);

    const { data: existing, error: exErr } = await supabase
      .from("results")
      .select("id, result_code")
      .eq("pairing_id", data.pairing_id)
      .maybeSingle();
    if (exErr) throw new Error(exErr.message);

    const { error } = await supabase.from("results").upsert(
      {
        pairing_id: data.pairing_id,
        result_code: data.result_code,
        white_score: whiteScoreFor(data.result_code),
        recorded_by: context.userId,
        recorded_at: new Date().toISOString(),
      },
      { onConflict: "pairing_id" },
    );
    if (error) throw new Error(error.message);

    await logEvent(
      supabase,
      pairing.round.tournament_id,
      existing ? "result_updated" : "result_recorded",
      {
        round_id: pairing.round.id,
        round_number: pairing.round.round_number,
        pairing_id: pairing.id,
        result_code: data.result_code,
        previous_code: existing?.result_code ?? null,
      },
    );

    await recordAuditEvent(supabase, {
      organizationId: membership.academyId,
      action: existing ? "result_updated" : "result_recorded",
      targetTournamentId: pairing.round.tournament_id,
      targetType: "pairing",
      targetId: pairing.id,
      metadata: {
        round_number: pairing.round.round_number,
        result: data.result_code,
        previous_result: existing?.result_code ?? null,
      },
    });

    return { ok: true as const };
  });

/**
 * Bulk-writes several results in one call. Fails atomically at the first
 * validation error before any write occurs.
 */
export const bulkRecordResults = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => bulkRecordResultsSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizeRoundOperation(context, data.round_id, "results.record");
    const supabase = context.supabase;

    const { data: round, error: rErr } = await supabase
      .from("rounds")
      .select(
        "id, tournament_id, round_number, status, published_at, " +
          "pairings(id, is_bye, white_player_id, black_player_id)",
      )
      .eq("id", data.round_id)
      .single();
    if (rErr) throw new Error(rErr.message);
    const r = round as unknown as {
      id: string;
      tournament_id: string;
      round_number: number;
      status: RoundStatus;
      published_at: string | null;
      pairings: Array<PairingShape>;
    };
    assertRoundAcceptsResults(r);

    const byId = new Map(r.pairings.map((p) => [p.id, p]));
    for (const entry of data.results) {
      const pairing = byId.get(entry.pairing_id);
      if (!pairing) throw new Error("A result targets a pairing outside this round.");
      const invalid = validateResultForPairing(pairing, entry.result_code);
      if (invalid) throw new Error(invalid);
    }
    // Reject duplicate pairing entries in the same batch.
    const seen = new Set<string>();
    for (const entry of data.results) {
      if (seen.has(entry.pairing_id)) {
        throw new Error("A pairing appears twice in the same batch.");
      }
      seen.add(entry.pairing_id);
    }

    const rows = data.results.map((entry) => ({
      pairing_id: entry.pairing_id,
      result_code: entry.result_code,
      white_score: whiteScoreFor(entry.result_code),
      recorded_by: context.userId,
      recorded_at: new Date().toISOString(),
    }));
    const { error } = await supabase.from("results").upsert(rows, { onConflict: "pairing_id" });
    if (error) throw new Error(error.message);

    await logEvent(supabase, r.tournament_id, "results_bulk_recorded", {
      round_id: r.id,
      round_number: r.round_number,
      count: rows.length,
    });

    return { ok: true as const, count: rows.length };
  });

/**
 * Removes a result. Only allowed while the round is still in progress; a
 * completed round is locked.
 */
export const clearResult = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => clearResultSchema.parse(data))
  .handler(async ({ data, context }) => {
    await authorizePairingOperation(context, data.pairing_id, "results.clear");
    const supabase = context.supabase;
    const pairing = await loadPairing(supabase, data.pairing_id);
    assertRoundAcceptsResults(pairing.round);

    const { error } = await supabase.from("results").delete().eq("pairing_id", data.pairing_id);
    if (error) throw new Error(error.message);

    await logEvent(supabase, pairing.round.tournament_id, "result_cleared", {
      round_id: pairing.round.id,
      round_number: pairing.round.round_number,
      pairing_id: pairing.id,
    });

    return { ok: true as const };
  });
