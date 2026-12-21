import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import { computePlayerStats } from "@/services/standings/compute-stats";
import { crossTableQuerySchema } from "@/services/standings/standings.schema";
import type { StandingsInput } from "@/services/standings/standings.types";

export interface CrossTableCell {
  round_number: number;
  opponent_id: string | null;
  opponent_name: string | null;
  color: "W" | "B" | null;
  /** Compact result symbol: "1", "½", "0", "+" (bye), "F+"/"F-", "-" (unplayed). */
  symbol: string;
  score: number;
  is_bye: boolean;
  pending: boolean;
  /** Running total for this player after this round. */
  running: number;
}

export interface CrossTableRow {
  player_id: string;
  name: string;
  rating: number;
  score: number;
  wins: number;
  draws: number;
  losses: number;
  cells: CrossTableCell[];
}

export interface CrossTable {
  rounds: number[];
  rows: CrossTableRow[];
}

export function buildCrossTable(input: StandingsInput): CrossTable {
  const stats = computePlayerStats(input);
  const nameById = new Map<string, string>();
  for (const p of input.players) nameById.set(p.id, p.name);

  const roundNumbers = Array.from(new Set(input.rounds.map((r) => r.round_number))).sort(
    (a, b) => a - b,
  );

  const rows: CrossTableRow[] = [];
  for (const [player_id, s] of stats) {
    let running = 0;
    const byRound = new Map(s.rounds.map((r) => [r.round_number, r]));
    const cells: CrossTableCell[] = roundNumbers.map((rn) => {
      const r = byRound.get(rn);
      if (!r) {
        return {
          round_number: rn,
          opponent_id: null,
          opponent_name: null,
          color: null,
          symbol: "",
          score: 0,
          is_bye: false,
          pending: true,
          running,
        };
      }
      running += r.score;
      return {
        round_number: rn,
        opponent_id: r.opponent_id,
        opponent_name: r.opponent_id ? (nameById.get(r.opponent_id) ?? null) : null,
        color: r.color,
        symbol: cellSymbol(r.score, r.is_bye, r.played, r.pending),
        score: r.score,
        is_bye: r.is_bye,
        pending: r.pending,
        running,
      };
    });
    rows.push({
      player_id,
      name: s.name,
      rating: s.rating,
      score: s.score,
      wins: s.wins,
      draws: s.draws,
      losses: s.losses,
      cells,
    });
  }

  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return { rounds: roundNumbers, rows };
}

function cellSymbol(score: number, isBye: boolean, played: boolean, pending: boolean): string {
  if (pending) return "";
  if (isBye) return "+";
  if (!played) return score === 1 ? "F+" : "F−";
  if (score === 1) return "1";
  if (score === 0.5) return "½";
  return "0";
}

export const getCrossTable = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => crossTableQuerySchema.parse(data))
  .handler(async ({ data, context }): Promise<CrossTable> => {
    await authorizeTournamentOperation(context, data.tournament_id, "standings.read");
    const supabase = context.supabase;

    // Roster, round history and the check-in pool are three independent reads
    // of the same tournament — the same shape `getStandings` already uses. They
    // ran one after the other, so the cross table waited on three sequential
    // round trips before any computation started.
    const { loadPairingPool } = await import("@/services/round/pairing-pool.server");
    const [{ data: enrolled, error: eErr }, { data: roundRows, error: rErr }, pool] =
      await Promise.all([
        supabase
          .from("tournament_players")
          .select("player_id, is_active, player:players(id, name, rating)")
          .eq("tournament_id", data.tournament_id),
        supabase
          .from("rounds")
          .select(
            "round_number, status, published_at, pairings(is_bye, white_player_id, black_player_id, results(result_code))",
          )
          .eq("tournament_id", data.tournament_id)
          .order("round_number", { ascending: true }),
        loadPairingPool(supabase, data.tournament_id),
      ]);
    if (eErr) throw new Error(eErr.message);
    if (rErr) throw new Error(rErr.message);
    const players = (enrolled ?? []).map((row) => {
      const r = row as unknown as {
        player_id: string;
        is_active: boolean;
        player: { name: string; rating: number } | { name: string; rating: number }[];
      };
      const p = Array.isArray(r.player) ? r.player[0] : r.player;
      return {
        id: r.player_id,
        name: p?.name ?? "Unknown",
        rating: p?.rating ?? 0,
        is_active: Boolean(r.is_active),
      };
    });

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
          // Automatic BYEs are stored without a results row (see completeRound).
          result_code: res?.result_code ?? (p.is_bye ? "bye" : null),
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

    // Phase 6.0 Sprint 6 — same active participant boundary as standings.
    const { collectHistoricalPlayerIds, filterActiveParticipants, resolveActiveParticipantIds } =
      await import("@/lib/checkin/participants");
    const active = resolveActiveParticipantIds({
      enrolledPlayerIds: players.map((p) => p.id),
      checkedInPlayerIds: pool.eligiblePlayerIds,
      historicalPlayerIds: collectHistoricalPlayerIds(rounds),
      usesCheckIn: pool.usesCheckIn,
    });

    return buildCrossTable({
      players: filterActiveParticipants(players, active),
      rounds,
      tiebreakOrder: [],
    });
  });
