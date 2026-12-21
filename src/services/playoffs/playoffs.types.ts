/**
 * Playoff Engine types (Phase 14, ADR-0018).
 *
 * A playoff is an independent engine layered on top of a finished tournament.
 * Playoff results never mutate tournament rounds, pairings, results or
 * standings — the Swiss score and its tiebreaks stay exactly as they were.
 */

export const PLAYOFF_TYPES = [
  "single_elimination",
  "double_elimination",
  "round_robin",
  "armageddon",
] as const;
export type PlayoffType = (typeof PLAYOFF_TYPES)[number];

/** Types the engine can actually run today. Others are schema-reserved. */
export const IMPLEMENTED_PLAYOFF_TYPES = ["single_elimination"] as const;

export const PLAYOFF_TYPE_LABELS: Record<PlayoffType, string> = {
  single_elimination: "Single Elimination",
  double_elimination: "Double Elimination",
  round_robin: "Round Robin",
  armageddon: "Armageddon",
};

export const PLAYOFF_STATUSES = ["draft", "running", "completed", "cancelled"] as const;
export type PlayoffStatus = (typeof PLAYOFF_STATUSES)[number];

export const PLAYOFF_PURPOSES = ["champion", "qualifier", "placement", "custom"] as const;
export type PlayoffPurpose = (typeof PLAYOFF_PURPOSES)[number];

export const PLAYOFF_PURPOSE_LABELS: Record<PlayoffPurpose, string> = {
  champion: "Champion",
  qualifier: "Qualifier",
  placement: "Placement",
  custom: "Custom",
};

export const PLAYOFF_MATCH_RESULTS = ["white_win", "black_win", "draw"] as const;
export type PlayoffMatchResult = (typeof PLAYOFF_MATCH_RESULTS)[number];

export const PLAYOFF_MATCH_RESULT_LABELS: Record<PlayoffMatchResult, string> = {
  white_win: "1-0",
  black_win: "0-1",
  draw: "½-½",
};

/** Bracket sizes the organizer can pick (player counts). */
export const PLAYOFF_PLAYER_COUNTS = [2, 3, 4, 5, 6, 7, 8] as const;

export type MatchSlot = "white" | "black";

export interface PlayoffPlayer {
  id: string;
  player_id: string;
  seed: number;
  name: string;
  rating: number;
  tournament_score: number | null;
}

export interface PlayoffMatch {
  id: string;
  playoff_round_id: string;
  round_number: number;
  board_number: number;
  white_player_id: string | null;
  black_player_id: string | null;
  result: PlayoffMatchResult | null;
  winner_player_id: string | null;
  next_match_id: string | null;
  next_slot: MatchSlot | null;
  is_bye: boolean;
  replay_count: number;
}

export interface PlayoffRound {
  id: string;
  round_number: number;
  label: string;
  status: "pending" | "paired" | "in_progress" | "completed";
  matches: PlayoffMatch[];
}

export interface Playoff {
  id: string;
  tournament_id: string;
  name: string;
  type: PlayoffType;
  purpose: PlayoffPurpose;
  status: PlayoffStatus;
  bracket_size: number;
  num_rounds: number;
  champion_player_id: string | null;
  notes: string | null;
  created_at: string;
  completed_at: string | null;
}

/** Everything a bracket view needs, in one read. */
export interface PlayoffBundle {
  playoff: Playoff;
  players: PlayoffPlayer[];
  rounds: PlayoffRound[];
  /** Resolved champion name when the bracket is decided. */
  champion_name: string | null;
}

/** Candidate for playoff selection, derived from tournament standings. */
export interface PlayoffCandidate {
  player_id: string;
  name: string;
  rating: number;
  rank: number;
  score: number;
  tied_for_first: boolean;
}
