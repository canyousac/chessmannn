import type { PlayerStats, PlayerStatsMap } from "@/services/standings/standings.types";

/**
 * Head-to-head is a pairwise comparator. When a group of players is tied
 * and every player in the group has met every other player in the group,
 * the sum of scores against the tied group breaks the tie.
 * Returns 0 when the criterion does not apply.
 */
export function headToHead(
  player: PlayerStats,
  tiedGroup: PlayerStats[],
  _all: PlayerStatsMap,
): number {
  if (tiedGroup.length < 2) return 0;
  const groupIds = new Set(tiedGroup.map((p) => p.player_id));
  groupIds.delete(player.player_id);

  // Require a full round-robin between the tied group before it applies.
  for (const opp of tiedGroup) {
    if (opp.player_id === player.player_id) continue;
    const met = player.rounds.some((r) => r.opponent_id === opp.player_id);
    if (!met) return 0;
  }

  let total = 0;
  for (const r of player.rounds) {
    if (r.opponent_id && groupIds.has(r.opponent_id)) total += r.score;
  }
  return total;
}
