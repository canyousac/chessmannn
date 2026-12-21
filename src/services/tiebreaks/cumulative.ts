import type { PlayerStats, PlayerStatsMap } from "@/services/standings/standings.types";

/** Sum of the player's own running score after each scored round. */
export function cumulative(player: PlayerStats): number {
  return player.runningScores.reduce((a, b) => a + b, 0);
}

/** Sum of each opponent's final score (including byes as 0). */
export function cumulativeOpponent(player: PlayerStats, all: PlayerStatsMap): number {
  let total = 0;
  for (const r of player.rounds) {
    if (r.opponent_id === null) continue;
    const opp = all.get(r.opponent_id);
    if (opp) total += opp.score;
  }
  return total;
}

/** Progressive Score = Cumulative. Alias kept for readability in UI configs. */
export const progressive = cumulative;
