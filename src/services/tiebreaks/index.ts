import type {
  PlayerStats,
  PlayerStatsMap,
  ExtendedTiebreakKey,
} from "@/services/standings/standings.types";
import { buchholz, buchholzCut1, solkoff } from "./buchholz";
import { medianBuchholz } from "./median";
import { sonnebornBerger } from "./sonneborn";
import { cumulative, cumulativeOpponent, progressive } from "./cumulative";
import { blackGames, mostBlacks, wins } from "./simple";
import { headToHead } from "./headToHead";

export { buchholz, buchholzCut1, solkoff } from "./buchholz";
export { medianBuchholz } from "./median";
export { sonnebornBerger } from "./sonneborn";
export { cumulative, cumulativeOpponent, progressive } from "./cumulative";
export { blackGames, mostBlacks, wins } from "./simple";
export { headToHead } from "./headToHead";

/**
 * Group-independent tiebreaks. Head-to-Head is intentionally excluded because
 * it depends on the whole tied cluster and is applied during comparison.
 */
export const TIEBREAK_FUNCTIONS: Record<
  Exclude<ExtendedTiebreakKey, "direct_encounter">,
  (p: PlayerStats, all: PlayerStatsMap) => number
> = {
  buchholz,
  buchholz_cut1: buchholzCut1,
  median: medianBuchholz,
  sonneborn_berger: sonnebornBerger,
  cumulative: (p) => cumulative(p),
  cumulative_opp: cumulativeOpponent,
  progressive: (p) => progressive(p),
  wins: (p) => wins(p),
  black_games: (p) => blackGames(p),
  most_blacks: (p) => mostBlacks(p),
};

/** Solkoff is just a Buchholz alias in some rulebooks. */
export const SOLKOFF: (p: PlayerStats, all: PlayerStatsMap) => number = solkoff;

export function evaluateTiebreak(
  key: ExtendedTiebreakKey,
  player: PlayerStats,
  all: PlayerStatsMap,
  tiedGroup: PlayerStats[],
): number {
  if (key === "direct_encounter") return headToHead(player, tiedGroup, all);
  return TIEBREAK_FUNCTIONS[key](player, all);
}
