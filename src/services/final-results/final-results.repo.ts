import type { SupabaseClient } from "@supabase/supabase-js";
import { computeStandings } from "@/services/standings/standings.functions";
import type { ExtendedTiebreakKey, StandingsRow } from "@/services/standings/standings.types";
import { loadPlayoffBundle } from "@/services/playoffs/playoffs.repo";
import type { PlayoffBundle } from "@/services/playoffs/playoffs.types";

/**
 * Read helpers for the Final Results engine (ADR-0019). They only READ — the
 * standings engine and the playoff engine are untouched.
 */

export async function loadStandingsRows(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<StandingsRow[]> {
  const { data: tournament, error: tErr } = await supabase
    .from("tournaments")
    .select("id, tiebreak_order, pairing_system")
    .eq("id", tournamentId)
    .single();
  if (tErr) throw new Error(tErr.message);

  const { data: enrolled, error: eErr } = await supabase
    .from("tournament_players")
    .select("player_id, is_active, player:players(id, name, rating)")
    .eq("tournament_id", tournamentId);
  if (eErr) throw new Error(eErr.message);

  const players = (enrolled ?? []).map((row) => {
    const r = row as unknown as {
      player_id: string;
      is_active: boolean;
      player:
        | { id: string; name: string; rating: number }
        | { id: string; name: string; rating: number }[];
    };
    const p = Array.isArray(r.player) ? r.player[0] : r.player;
    return {
      id: r.player_id,
      name: p?.name ?? "Unknown",
      rating: p?.rating ?? 0,
      is_active: Boolean(r.is_active),
    };
  });

  const { data: roundRows, error: rErr } = await supabase
    .from("rounds")
    .select(
      "round_number, status, published_at, pairings(is_bye, white_player_id, black_player_id, results(result_code))",
    )
    .eq("tournament_id", tournamentId)
    .order("round_number", { ascending: true });
  if (rErr) throw new Error(rErr.message);

  const rounds = (roundRows ?? []).map((r) => {
    const raw = r as unknown as {
      round_number: number;
      status: string;
      published_at: string | null;
      pairings: {
        is_bye: boolean;
        white_player_id: string | null;
        black_player_id: string | null;
        results: { result_code: string }[] | { result_code: string } | null;
      }[];
    };
    const pairings = (raw.pairings ?? []).map((p) => {
      const res = Array.isArray(p.results) ? p.results[0] : p.results;
      return {
        white_player_id: p.white_player_id,
        black_player_id: p.black_player_id,
        is_bye: Boolean(p.is_bye),
        result_code: res?.result_code ?? null,
      };
    });
    return {
      round_number: raw.round_number,
      is_scored:
        raw.status === "completed" ||
        raw.status === "in_progress" ||
        (raw.status === "paired" && !!raw.published_at),
      pairings,
    };
  });

  const t = tournament as { tiebreak_order: string[] | null; pairing_system: string | null };
  return computeStandings({
    players,
    rounds,
    tiebreakOrder: (t.tiebreak_order ?? []) as ExtendedTiebreakKey[],
    pairingSystem: t.pairing_system,
  }).rows;
}

/** First playoff of a tournament, or null. */
export async function loadTournamentPlayoff(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<PlayoffBundle | null> {
  const { data: row, error } = await supabase
    .from("playoffs")
    .select("id")
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return null;
  return loadPlayoffBundle(supabase, (row as { id: string }).id);
}

/** Tournament lifecycle status (Phase 14.2 — gates Final Results). */
export async function loadTournamentStatus(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<string> {
  const { data, error } = await supabase
    .from("tournaments")
    .select("status")
    .eq("id", tournamentId)
    .single();
  if (error) throw new Error(error.message);
  return (data as { status: string }).status;
}
