import type { PlayerStats, PlayerStatsMap } from "@/services/standings/standings.types";

/**
 * Sonneborn-Berger: sum of each defeated opponent's score plus half of each
 * drawn opponent's score. Byes and unplayed rounds contribute nothing.
 */
export function sonnebornBerger(player: PlayerStats, all: PlayerStatsMap): number {
  let sb = 0;
  for (const r of player.rounds) {
    if (r.opponent_id === null) continue;
    const opp = all.get(r.opponent_id);
    if (!opp) continue;
    if (r.score === 1) sb += opp.score;
    else if (r.score === 0.5) sb += 0.5 * opp.score;
  }
  return sb;
}
