import type { PlayerStats, PlayerStatsMap } from "@/services/standings/standings.types";

/** Sum of every opponent's final score. Byes contribute 0 (no opponent). */
export function buchholz(player: PlayerStats, all: PlayerStatsMap): number {
  return opponentScores(player, all).reduce((a, b) => a + b, 0);
}

/** Buchholz Cut-1: drop the lowest opponent score. */
export function buchholzCut1(player: PlayerStats, all: PlayerStatsMap): number {
  const scores = opponentScores(player, all);
  if (scores.length <= 1) return 0;
  const sorted = [...scores].sort((a, b) => a - b);
  return sorted.slice(1).reduce((a, b) => a + b, 0);
}

/** Solkoff is an alias for full Buchholz. */
export const solkoff = buchholz;

/** Ordered list of scored opponent scores, skipping byes. */
export function opponentScores(player: PlayerStats, all: PlayerStatsMap): number[] {
  const scores: number[] = [];
  for (const r of player.rounds) {
    if (r.opponent_id === null) continue;
    const opp = all.get(r.opponent_id);
    if (opp) scores.push(opp.score);
  }
  return scores;
}
