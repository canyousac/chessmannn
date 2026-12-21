import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveTiebreakOrder } from "@/lib/tournaments/tiebreaks";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import { computePlayerStats } from "./compute-stats";
import { evaluateTiebreak, TIEBREAK_FUNCTIONS } from "@/services/tiebreaks";
import {
  EXTENDED_TIEBREAK_KEYS,
  type ExtendedTiebreakKey,
  type PlayerStats,
  type PlayerStatsMap,
  type StandingsInput,
  type StandingsResult,
  type StandingsRow,
} from "./standings.types";
import { standingsQuerySchema } from "./standings.schema";

/**
 * Pure standings computation (ADR-0003, ADR-0013). Deterministic and
 * side-effect free — safe to run on server or client.
 */
export function computeStandings(input: StandingsInput): StandingsResult {
  const stats = computePlayerStats(input);
  const tiebreakOrder = normalizeTiebreakOrder(
    resolveTiebreakOrder(input.tiebreakOrder, input.pairingSystem),
  );
  const roundsCounted = input.rounds.filter(
    (r) => r.is_scored && (!input.throughRound || r.round_number <= input.throughRound),
  ).length;

  // Precompute group-independent tiebreaks for every player.
  for (const p of stats.values()) {
    p.rounds.sort((a, b) => a.round_number - b.round_number);
  }
  const tbCache = new Map<string, Record<ExtendedTiebreakKey, number>>();
  for (const p of stats.values()) {
    const row: Partial<Record<ExtendedTiebreakKey, number>> = {};
    for (const key of EXTENDED_TIEBREAK_KEYS) {
      if (key === "direct_encounter") continue;
      row[key] = TIEBREAK_FUNCTIONS[key](p, stats);
    }
    row.direct_encounter = 0;
    tbCache.set(p.player_id, row as Record<ExtendedTiebreakKey, number>);
  }

  // Rank: descending score → applied tiebreaks → rating → name.
  const players = [...stats.values()].sort((a, b) => cmp(a, b, tiebreakOrder, stats, tbCache));

  const rows: StandingsRow[] = players.map((p, i) => ({
    rank: i + 1,
    player_id: p.player_id,
    name: p.name,
    rating: p.rating,
    score: p.score,
    gamesPlayed: p.gamesPlayed,
    wins: p.wins,
    draws: p.draws,
    losses: p.losses,
    byes: p.byes,
    whiteGames: p.whiteGames,
    blackGames: p.blackGames,
    tiebreaks: tbCache.get(p.player_id)!,
    rank_group: 0,
    rank_group_size: 1,
    is_rank_resolved: true,
  }));

  // Same-score cluster ⇒ shared rank number (competition ranking). Two players
  // only share a rank when EVERY configured tiebreak leaves them level; the
  // rating / name fallback breaks the sort order but never resolves a rank.
  for (let i = 1; i < rows.length; i++) {
    if (compareByTiebreaks(players[i - 1], players[i], tiebreakOrder, stats, tbCache) === 0) {
      rows[i].rank = rows[i - 1].rank;
    }
  }

  // Ranking metadata (Phase 14.3, ADR-0020). `rank_group` clusters players the
  // configured tiebreaks could not separate; a group of one is a resolved rank.
  let group = 0;
  for (let i = 0; i < rows.length; i++) {
    if (i > 0 && rows[i].rank !== rows[i - 1].rank) group++;
    rows[i].rank_group = group;
  }
  const groupSizes = new Map<number, number>();
  for (const r of rows) groupSizes.set(r.rank_group, (groupSizes.get(r.rank_group) ?? 0) + 1);
  for (const r of rows) {
    r.rank_group_size = groupSizes.get(r.rank_group) ?? 1;
    r.is_rank_resolved = r.rank_group_size === 1;
  }

  return { rows, tiebreakOrder, stats, roundsCounted };
}

function normalizeTiebreakOrder(
  order: readonly (string | ExtendedTiebreakKey)[],
): ExtendedTiebreakKey[] {
  const known = new Set<string>(EXTENDED_TIEBREAK_KEYS);
  const seen = new Set<string>();
  const out: ExtendedTiebreakKey[] = [];
  for (const k of order) {
    if (known.has(k) && !seen.has(k)) {
      seen.add(k);
      out.push(k as ExtendedTiebreakKey);
    }
  }
  return out;
}

/**
 * Score + configured tiebreaks only. Returns 0 when the configured regulations
 * cannot separate the two players — that is what makes a rank "unresolved".
 */
function compareByTiebreaks(
  a: PlayerStats,
  b: PlayerStats,
  order: ExtendedTiebreakKey[],
  all: PlayerStatsMap,
  cache: Map<string, Record<ExtendedTiebreakKey, number>>,
): number {
  if (a.score !== b.score) return b.score - a.score;
  const cacheA = cache.get(a.player_id)!;
  const cacheB = cache.get(b.player_id)!;
  for (const key of order) {
    let va = cacheA[key];
    let vb = cacheB[key];
    if (key === "direct_encounter") {
      const pair = [a, b];
      va = evaluateTiebreak(key, a, all, pair);
      vb = evaluateTiebreak(key, b, all, pair);
    }
    if (va !== vb) return vb - va;
  }
  return 0;
}

function cmp(
  a: PlayerStats,
  b: PlayerStats,
  order: ExtendedTiebreakKey[],
  all: PlayerStatsMap,
  cache: Map<string, Record<ExtendedTiebreakKey, number>>,
): number {
  const byTiebreaks = compareByTiebreaks(a, b, order, all, cache);
  if (byTiebreaks !== 0) return byTiebreaks;
  if (a.rating !== b.rating) return b.rating - a.rating;
  return a.name.localeCompare(b.name);
}

/**
 * Server function: loads raw tournament data and derives standings. Always
 * reads-through — no cache, no persisted standings.
 */
export const getStandings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => standingsQuerySchema.parse(data))
  .handler(async ({ data, context }): Promise<StandingsResult> => {
    await authorizeTournamentOperation(context, data.tournament_id, "standings.read");
    const supabase = context.supabase;

    // Settings, roster, round history and the check-in pool are four
    // independent reads of the same tournament. They used to run one after the
    // other, so the page waited for four sequential round trips before any
    // computation started; they now run together.
    const { loadPairingPool } = await import("@/services/round/pairing-pool.server");
    const [
      { data: tournament, error: tErr },
      { data: enrolled, error: eErr },
      { data: roundRows, error: rErr },
      pool,
    ] = await Promise.all([
      supabase
        .from("tournaments")
        .select("id, tiebreak_order, pairing_system")
        .eq("id", data.tournament_id)
        .single(),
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
    if (tErr) throw new Error(tErr.message);
    if (eErr) throw new Error(eErr.message);
    if (rErr) throw new Error(rErr.message);
    const t = tournament as { tiebreak_order: string[] | null; pairing_system: string | null };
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

    // Phase 6.0 Sprint 6 — check-in is the active participant boundary. The
    // pool is resolved server-side (never from client input); players already
    // present in generated rounds stay so history is never rewritten.
    const { collectHistoricalPlayerIds, filterActiveParticipants, resolveActiveParticipantIds } =
      await import("@/lib/checkin/participants");

    const active = resolveActiveParticipantIds({
      enrolledPlayerIds: players.map((p) => p.id),
      checkedInPlayerIds: pool.eligiblePlayerIds,
      historicalPlayerIds: collectHistoricalPlayerIds(rounds),
      usesCheckIn: pool.usesCheckIn,
    });

    return computeStandings({
      players: filterActiveParticipants(players, active),
      rounds,
      tiebreakOrder: (t.tiebreak_order ?? []) as ExtendedTiebreakKey[],
      pairingSystem: t.pairing_system,
      throughRound: data.through_round,
    });
  });
