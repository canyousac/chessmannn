import type { PairingCandidate } from "@/lib/pairing";
import { computePlayerStats } from "@/services/standings/compute-stats";
import type { RoundOutcome, StandingsInputPairing } from "@/services/standings/standings.types";

type PlayerRounds = RoundOutcome[];

export interface HistoryPlayer {
  player_id: string;
  name: string;
  rating: number;
  seed: number | null;
  has_received_bye: boolean;
  is_active: boolean;
}

export interface HistoryRound {
  round_number: number;
  pairings: StandingsInputPairing[];
}

/**
 * Derived downfloat history (Phase 16.1, ADR-0023).
 *
 * A player floated down in round R when they were paired against an opponent
 * who had *fewer* points going into that round. The engine's quality criteria
 * (C.19/C.20 — total previous floats and float distribution) were inert while
 * `float_history` was always empty. It is derived here, never stored
 * (ADR-0003), from the same per-round outcomes standings use.
 *
 * Phase 16.2 (ADR-0025): the caller now sorts each player's rounds once and
 * shares that array with this function (it previously sorted the same rounds
 * here and again when assembling the candidate). Because the shared array is
 * already ascending by round number, the collected float rounds come out
 * ascending too, so the trailing sort is a stable no-op and the returned arrays
 * are identical to before.
 */
function buildFloatHistory(
  sortedRounds: Map<
    string,
    ReadonlyArray<{ round_number: number; opponent_id: string | null; score: number }>
  >,
): Map<string, number[]> {
  // Cumulative score for each player *before* each round.
  const scoreBefore = new Map<string, Map<number, number>>();
  for (const [playerId, rounds] of sortedRounds) {
    const perRound = new Map<number, number>();
    let running = 0;
    for (const r of rounds) {
      perRound.set(r.round_number, running);
      running += r.score;
    }
    scoreBefore.set(playerId, perRound);
  }

  const floats = new Map<string, number[]>();
  for (const [playerId, rounds] of sortedRounds) {
    const own = scoreBefore.get(playerId);
    const floated: number[] = [];
    for (const r of rounds) {
      if (!r.opponent_id) continue;
      const mine = own?.get(r.round_number) ?? 0;
      const opp = scoreBefore.get(r.opponent_id)?.get(r.round_number) ?? 0;
      if (mine > opp) floated.push(r.round_number);
    }
    floats.set(
      playerId,
      floated.sort((a, b) => a - b),
    );
  }
  return floats;
}

/**
 * Builds provider input from the tournament's played history.
 *
 * Pairing providers are pure: they can only avoid rematches, balance colours
 * and rotate byes if the caller hands them the real score / opponent / colour
 * history. Derived exclusively from persisted rounds (ADR-0003: standings and
 * pairing inputs are derived, never stored).
 */
export function buildPairingCandidates(
  players: HistoryPlayer[],
  previousRounds: HistoryRound[],
): PairingCandidate[] {
  const stats = computePlayerStats({
    players: players.map((p) => ({
      id: p.player_id,
      name: p.name,
      rating: p.rating,
      is_active: p.is_active,
    })),
    rounds: previousRounds.map((r) => ({
      round_number: r.round_number,
      is_scored: true,
      pairings: r.pairings,
    })),
    tiebreakOrder: [],
  });

  // Sort each player's rounds exactly once and share the result with the float
  // derivation and the candidate assembly (Phase 16.2, ADR-0025).
  const sortedRounds = new Map<string, PlayerRounds>();
  for (const [playerId, s] of stats) {
    sortedRounds.set(
      playerId,
      [...s.rounds].sort((a, b) => a.round_number - b.round_number),
    );
  }

  const floatHistory = buildFloatHistory(sortedRounds);

  return players.map((p) => {
    const s = stats.get(p.player_id);
    const rounds = sortedRounds.get(p.player_id) ?? [];
    const opponents: string[] = [];
    const colors: Array<"W" | "B"> = [];
    let sawBye = false;
    for (const r of rounds) {
      if (r.opponent_id) opponents.push(r.opponent_id);
      if (r.color === "W" || r.color === "B") colors.push(r.color);
      if (r.is_bye) sawBye = true;
    }
    return {
      player_id: p.player_id,
      name: p.name,
      rating: p.rating,
      seed: p.seed,
      score: s?.score ?? 0,
      opponents,
      colors,
      has_received_bye: p.has_received_bye || sawBye,
      is_active: p.is_active,
      float_history: floatHistory.get(p.player_id) ?? [],
    };
  });
}
