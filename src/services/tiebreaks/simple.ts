import type { PlayerStats } from "@/services/standings/standings.types";

export function wins(player: PlayerStats): number {
  return player.wins;
}

export function blackGames(player: PlayerStats): number {
  return player.blackGames;
}

/** Alias of black_games — reference project calls it "Most Blacks". */
export const mostBlacks = blackGames;
