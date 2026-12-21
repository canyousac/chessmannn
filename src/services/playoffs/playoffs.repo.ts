import type { SupabaseClient } from "@supabase/supabase-js";
import { buildBracket, type BracketPlan } from "./bracket-builder";
import {
  buildPlayoffBundle,
  type PlayerInfo,
  type RawPlayoffMatchRow,
  type RawPlayoffPlayerRow,
  type RawPlayoffRoundRow,
  type RawPlayoffRow,
} from "./playoffs.mappers";
import type { PlayoffBundle } from "./playoffs.types";
import type { MatchPatch } from "./progress-playoff";
import { isTournamentCompleted } from "@/services/tournament/status";

/**
 * Playoff persistence helpers (Phase 14, ADR-0018).
 *
 * Kept out of `playoffs.functions.ts` so that file stays a thin wrapper of
 * `createServerFn` declarations (server-function code splitting strips handler
 * bodies but keeps module scope).
 */

export const PLAYOFF_SELECT =
  "id, tournament_id, name, type, purpose, status, bracket_size, num_rounds, " +
  "champion_player_id, notes, created_at, completed_at";

export const MATCH_SELECT =
  "id, playoff_round_id, board_number, white_player_id, black_player_id, result, " +
  "winner_player_id, next_match_id, next_slot, is_bye, replay_count";

export async function logPlayoffEvent(
  supabase: SupabaseClient,
  tournament_id: string,
  event_type: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const { error } = await supabase.rpc("log_history_event", {
    _tournament_id: tournament_id,
    _event_type: event_type,
    _payload: payload,
  });
  // Audit failures must never break the primary write.
  if (error) console.warn("history_log write failed:", error.message);
}

export async function loadPlayerInfo(
  supabase: SupabaseClient,
  playerIds: string[],
): Promise<Map<string, PlayerInfo>> {
  const map = new Map<string, PlayerInfo>();
  if (playerIds.length === 0) return map;
  const { data, error } = await supabase
    .from("players")
    .select("id, name, rating")
    .in("id", playerIds);
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as { id: string; name: string; rating: number | null }[]) {
    map.set(row.id, { name: row.name, rating: row.rating ?? 0 });
  }
  return map;
}

export async function loadPlayoffRow(
  supabase: SupabaseClient,
  playoffId: string,
): Promise<RawPlayoffRow> {
  const { data, error } = await supabase
    .from("playoffs")
    .select(PLAYOFF_SELECT)
    .eq("id", playoffId)
    .single();
  if (error) throw new Error(error.message);
  return data as unknown as RawPlayoffRow;
}

export async function loadRoundNumbers(
  supabase: SupabaseClient,
  playoffId: string,
): Promise<Map<string, number>> {
  const { data, error } = await supabase
    .from("playoff_rounds")
    .select("id, round_number")
    .eq("playoff_id", playoffId);
  if (error) throw new Error(error.message);
  return new Map(
    ((data ?? []) as { id: string; round_number: number }[]).map((r) => [r.id, r.round_number]),
  );
}

export async function loadMatchRows(
  supabase: SupabaseClient,
  roundIds: string[],
): Promise<RawPlayoffMatchRow[]> {
  if (roundIds.length === 0) return [];
  const { data, error } = await supabase
    .from("playoff_matches")
    .select(MATCH_SELECT)
    .in("playoff_round_id", roundIds);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as RawPlayoffMatchRow[];
}

/** One read-through bundle: playoff + seeds + rounds + matches + names. */
export async function loadPlayoffBundle(
  supabase: SupabaseClient,
  playoffId: string,
): Promise<PlayoffBundle> {
  const playoff = await loadPlayoffRow(supabase, playoffId);

  const [playersRes, roundsRes] = await Promise.all([
    supabase
      .from("playoff_players")
      .select("id, player_id, seed, tournament_score")
      .eq("playoff_id", playoffId),
    supabase
      .from("playoff_rounds")
      .select("id, round_number, label")
      .eq("playoff_id", playoffId)
      .order("round_number", { ascending: true }),
  ]);
  if (playersRes.error) throw new Error(playersRes.error.message);
  if (roundsRes.error) throw new Error(roundsRes.error.message);

  const players = (playersRes.data ?? []) as unknown as RawPlayoffPlayerRow[];
  const rounds = (roundsRes.data ?? []) as unknown as RawPlayoffRoundRow[];
  const matches = await loadMatchRows(
    supabase,
    rounds.map((r) => r.id),
  );

  const ids = new Set<string>(players.map((p) => p.player_id));
  if (playoff.champion_player_id) ids.add(playoff.champion_player_id);
  const playerInfo = await loadPlayerInfo(supabase, [...ids]);

  return buildPlayoffBundle({ playoff, players, rounds, matches, playerInfo });
}

/** Inserts rounds + matches for a bracket plan and wires the advance links. */
export async function writeBracket(
  supabase: SupabaseClient,
  playoffId: string,
  plan: BracketPlan,
  seededPlayerIds: string[],
): Promise<void> {
  const { data: roundRows, error: rErr } = await supabase
    .from("playoff_rounds")
    .insert(
      plan.roundLabels.map((label, i) => ({
        playoff_id: playoffId,
        round_number: i + 1,
        label,
        status: i === 0 ? "paired" : "pending",
      })),
    )
    .select("id, round_number");
  if (rErr) throw new Error(rErr.message);

  const roundIdByNumber = new Map(
    ((roundRows ?? []) as { id: string; round_number: number }[]).map((r) => [
      r.round_number,
      r.id,
    ]),
  );
  const numberByRoundId = new Map(
    [...roundIdByNumber.entries()].map(([number, id]) => [id, number] as const),
  );

  const playerBySeed = (seed: number | null) =>
    seed == null ? null : (seededPlayerIds[seed - 1] ?? null);

  const { data: matchRows, error: mErr } = await supabase
    .from("playoff_matches")
    .insert(
      plan.matches.map((m) => ({
        playoff_round_id: roundIdByNumber.get(m.round_number)!,
        board_number: m.board_number,
        white_player_id: playerBySeed(m.white_seed),
        black_player_id: playerBySeed(m.black_seed),
        is_bye: m.is_bye,
        next_slot: m.next_slot,
      })),
    )
    .select("id, playoff_round_id, board_number");
  if (mErr) throw new Error(mErr.message);

  const idByKey = new Map<string, string>();
  for (const row of (matchRows ?? []) as {
    id: string;
    playoff_round_id: string;
    board_number: number;
  }[]) {
    idByKey.set(`r${numberByRoundId.get(row.playoff_round_id)}-m${row.board_number}`, row.id);
  }

  for (const m of plan.matches) {
    if (!m.next_key) continue;
    const id = idByKey.get(m.key);
    const nextId = idByKey.get(m.next_key);
    if (!id || !nextId) continue;
    const { error } = await supabase
      .from("playoff_matches")
      .update({ next_match_id: nextId })
      .eq("id", id);
    if (error) throw new Error(error.message);
  }
}

/** Rebuilds an existing playoff's bracket from its seeded players. */
export async function rebuildBracket(
  supabase: SupabaseClient,
  playoff: RawPlayoffRow,
): Promise<BracketPlan> {
  const { data: playerRows, error: plErr } = await supabase
    .from("playoff_players")
    .select("player_id, seed")
    .eq("playoff_id", playoff.id)
    .order("seed", { ascending: true });
  if (plErr) throw new Error(plErr.message);
  const seeded = ((playerRows ?? []) as { player_id: string; seed: number }[]).map(
    (r) => r.player_id,
  );

  const { error: delErr } = await supabase
    .from("playoff_rounds")
    .delete()
    .eq("playoff_id", playoff.id);
  if (delErr) throw new Error(delErr.message);

  const plan = buildBracket(seeded.length);
  await writeBracket(supabase, playoff.id, plan, seeded);
  return plan;
}

export interface MatchContext {
  playoff: RawPlayoffRow;
  matches: (RawPlayoffMatchRow & { round_number: number })[];
}

/** Loads the playoff a match belongs to, plus every match with round numbers. */
export async function loadMatchContext(
  supabase: SupabaseClient,
  matchId: string,
): Promise<MatchContext> {
  const { data: mRow, error: mErr } = await supabase
    .from("playoff_matches")
    .select("id, round:playoff_rounds(playoff_id)")
    .eq("id", matchId)
    .single();
  if (mErr) throw new Error(mErr.message);
  const raw = mRow as unknown as {
    round: { playoff_id: string } | { playoff_id: string }[];
  };
  const round = Array.isArray(raw.round) ? raw.round[0] : raw.round;
  if (!round) throw new Error("Playoff match has no parent round.");

  const playoff = await loadPlayoffRow(supabase, round.playoff_id);
  const numbers = await loadRoundNumbers(supabase, playoff.id);
  const rows = await loadMatchRows(supabase, [...numbers.keys()]);

  return {
    playoff,
    matches: rows.map((m) => ({
      ...m,
      round_number: numbers.get(m.playoff_round_id) ?? 0,
    })),
  };
}

export async function applyMatchPatches(
  supabase: SupabaseClient,
  patches: MatchPatch[],
): Promise<void> {
  for (const { id, ...fields } of patches) {
    const { error } = await supabase.from("playoff_matches").update(fields).eq("id", id);
    if (error) throw new Error(error.message);
  }
}

/** Guards a create: the Swiss must be over and every player enrolled. */
export async function assertPlayoffCreatable(
  supabase: SupabaseClient,
  tournamentId: string,
  playerIds: string[],
  purpose: string,
): Promise<void> {
  const { data: tRow, error: tErr } = await supabase
    .from("tournaments")
    .select("id, status")
    .eq("id", tournamentId)
    .single();
  if (tErr) throw new Error(tErr.message);
  if (!isTournamentCompleted((tRow as { status: string }).status)) {
    throw new Error("Finish the tournament before creating a playoff.");
  }

  const { data: enrolled, error: eErr } = await supabase
    .from("tournament_players")
    .select("player_id")
    .eq("tournament_id", tournamentId)
    .in("player_id", playerIds);
  if (eErr) throw new Error(eErr.message);
  if ((enrolled ?? []).length !== playerIds.length) {
    throw new Error("Every playoff player must be enrolled in the tournament.");
  }

  const { data: existing, error: exErr } = await supabase
    .from("playoffs")
    .select("id")
    .eq("tournament_id", tournamentId)
    .eq("purpose", purpose)
    .maybeSingle();
  if (exErr) throw new Error(exErr.message);
  if (existing) throw new Error(`A ${purpose} playoff already exists for this tournament.`);
}
