/**
 * Final Results Engine types (Phase 14.1, ADR-0019).
 *
 * Final Results are the official finishing order of the tournament once an
 * optional playoff has decided the title. They are ALWAYS derived from two
 * immutable inputs — the frozen Swiss / Round Robin standings and the playoff
 * bracket — and are never persisted (ADR-0003, ADR-0018).
 */

export const FINAL_RESULTS_STATUSES = [
  "standings_only",
  "pending",
  "configuration_review",
  "final",
] as const;
export type FinalResultsStatus = (typeof FINAL_RESULTS_STATUSES)[number];

export const FINAL_RESULTS_STATUS_LABELS: Record<FinalResultsStatus, string> = {
  standings_only: "Final",
  pending: "Pending",
  configuration_review: "Pending",
  final: "Final",
};

/** How far a player got in the playoff, or that they never qualified. */
export interface PlayoffExit {
  /** Furthest playoff round the player appeared in (1-based), null if none. */
  round_number: number | null;
  /** Human label: "Champion", "Runner-up", "Lost in Semifinal", "—". */
  label: string;
  /** Ranking tier: higher is better. Non-qualifiers use -1. */
  tier: number;
}

export interface FinalResultRow {
  final_rank: number;
  player_id: string;
  name: string;
  rating: number;
  /** Rank in the frozen Swiss / Round Robin standings. */
  standings_rank: number;
  /** Score in the main tournament — playoff games never change it. */
  score: number;
  qualified: boolean;
  is_champion: boolean;
  is_runner_up: boolean;
  exit: PlayoffExit;
}

export interface FinalResults {
  status: FinalResultsStatus;
  /** Empty while the status is pending or under review — no partial placings. */
  rows: FinalResultRow[];
  has_playoff: boolean;
  playoff_name: string | null;
  playoff_status: string | null;
  champion_name: string | null;
  runner_up_name: string | null;
  /** Winner of the main tournament phase (standings rank 1). */
  standings_winner_name: string | null;
  /** Why the result is still pending, when it is. */
  pending_reason: string | null;
}

/** Minimal standings shape the engine consumes (StandingsRow satisfies it). */
export interface FinalResultsStandingsRow {
  rank: number;
  player_id: string;
  name: string;
  rating: number;
  score: number;
}

/** Extra context the engine needs to decide eligibility (Phase 14.2). */
export interface FinalResultsOptions {
  /** Tournament lifecycle status; anything but "completed" keeps results pending. */
  tournament_status?: string;
  /**
   * Phase 14.3.1 — a playoff is required but its configuration is still under
   * organizer review, so no playoff exists yet. Results stay unpublished.
   */
  playoff_configuration_review?: boolean;
}
