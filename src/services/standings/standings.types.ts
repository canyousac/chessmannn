import type { TiebreakKey } from "@/services/tournament/tournaments.schema";

/**
 * Per-round outcome for a single player, viewed from that player's side of
 * the board. `null` on `opponent_id` marks a bye or a missing pairing.
 */
export interface RoundOutcome {
  round_number: number;
  opponent_id: string | null;
  color: "W" | "B" | null;
  /** Score the player earned in this round (0, 0.5, 1). */
  score: number;
  is_bye: boolean;
  /** Whether the game was actually played (played + non-forfeit). */
  played: boolean;
  /** True when there is no result row yet. */
  pending: boolean;
}

export interface PlayerStats {
  player_id: string;
  name: string;
  rating: number;
  is_active: boolean;
  score: number;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  byes: number;
  whiteGames: number;
  blackGames: number;
  /** Cumulative score after each played round (in order). */
  runningScores: number[];
  /** One entry per tournament round the player was scheduled in. */
  rounds: RoundOutcome[];
}

export type PlayerStatsMap = Map<string, PlayerStats>;

/** Set of every tiebreak the engine exposes. Superset of persisted keys. */
export const EXTENDED_TIEBREAK_KEYS = [
  "buchholz",
  "buchholz_cut1",
  "median",
  "sonneborn_berger",
  "cumulative",
  "cumulative_opp",
  "progressive",
  "direct_encounter",
  "wins",
  "black_games",
  "most_blacks",
] as const;
export type ExtendedTiebreakKey = (typeof EXTENDED_TIEBREAK_KEYS)[number];

export const EXTENDED_TIEBREAK_LABELS: Record<ExtendedTiebreakKey, string> = {
  buchholz: "Buchholz",
  buchholz_cut1: "Buchholz Cut-1",
  median: "Median Buchholz",
  sonneborn_berger: "Sonneborn–Berger",
  cumulative: "Cumulative",
  cumulative_opp: "Cumulative Opponent",
  progressive: "Progressive Score",
  direct_encounter: "Direct Encounter",
  wins: "Wins",
  black_games: "Games with Black",
  most_blacks: "Most Blacks",
};

export interface StandingsRow {
  rank: number;
  player_id: string;
  name: string;
  rating: number;
  score: number;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  byes: number;
  whiteGames: number;
  blackGames: number;
  tiebreaks: Record<ExtendedTiebreakKey, number>;
  /**
   * Ranking metadata (Phase 14.3, ADR-0020). Players the configured tiebreak
   * sequence could not separate share a `rank_group`; `is_rank_resolved` is
   * true only when this player owns the position outright.
   */
  rank_group: number;
  rank_group_size: number;
  is_rank_resolved: boolean;
}

export interface StandingsInputPlayer {
  id: string;
  name: string;
  rating: number;
  is_active?: boolean;
}

export interface StandingsInputPairing {
  white_player_id: string | null;
  black_player_id: string | null;
  is_bye: boolean;
  result_code: string | null;
}

export interface StandingsInputRound {
  round_number: number;
  /** Only rounds that are effectively completed contribute to standings. */
  is_scored: boolean;
  pairings: StandingsInputPairing[];
}

export interface StandingsInput {
  players: StandingsInputPlayer[];
  rounds: StandingsInputRound[];
  /** Ordered list of tiebreak keys to apply for ranking. */
  tiebreakOrder: readonly (TiebreakKey | ExtendedTiebreakKey)[];
  /**
   * Tournament pairing system. Used to resolve the default "all applicable
   * tiebreaks" order when `tiebreakOrder` is empty.
   */
  pairingSystem?: string | null;
  /** Optional cap on the last round considered (for the round selector). */
  throughRound?: number;
}

export interface StandingsResult {
  rows: StandingsRow[];
  tiebreakOrder: ExtendedTiebreakKey[];
  stats: PlayerStatsMap;
  roundsCounted: number;
}
