import type { PlayerStats, PlayerStatsMap } from "@/services/standings/standings.types";
import { opponentScores } from "./buchholz";

/**
 * USCF Modified Median (Rule 34E3):
 *   - Player scored > 50%: drop the lowest opponent score.
 *   - Player scored < 50%: drop the highest opponent score.
 *   - Player scored exactly 50%: drop both the lowest and highest.
 * Byes are excluded from both the score-from-games and the opponent list.
 */
export function medianBuchholz(player: PlayerStats, all: PlayerStatsMap): number {
  const scores = opponentScores(player, all);
  if (scores.length === 0) return 0;
  if (scores.length === 1) return scores[0];

  const played = player.rounds.filter((r) => r.opponent_id !== null);
  const games = played.length;
  const scoreFromGames = played.reduce((s, r) => s + r.score, 0);

  const sorted = [...scores].sort((a, b) => a - b);
  if (games === 0) return sorted.reduce((a, b) => a + b, 0);
  const pct = scoreFromGames / games;

  if (pct > 0.5) return sorted.slice(1).reduce((a, b) => a + b, 0);
  if (pct < 0.5) return sorted.slice(0, -1).reduce((a, b) => a + b, 0);
  if (sorted.length >= 3) return sorted.slice(1, -1).reduce((a, b) => a + b, 0);
  return 0;
}
