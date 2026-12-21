import {
  PLAYOFF_TYPE_LABELS,
  type PlayoffBundle,
  type PlayoffStatus,
  type PlayoffType,
} from "@/services/playoffs/playoffs.types";
import { isTournamentCompleted } from "@/services/tournament/status";
import type { FinalResultsStandingsRow } from "./final-results.types";

/**
 * Playoff Qualification Preview (Phase 14.2).
 *
 * Informational only. Projected qualifiers are derived from the CURRENT
 * Swiss / Round Robin standings — the standings engine has already applied
 * the tournament's tiebreaks, so this is exactly the cut that would happen if
 * the tournament ended right now. Nothing here is persisted and no engine is
 * mutated.
 */

export interface ProjectedQualifier {
  rank: number;
  player_id: string;
  name: string;
  score: number;
  /** False only once the tournament is completed and the cut is locked. */
  provisional: boolean;
}

export interface PlayoffPreview {
  /** True when the tournament is completed: qualification no longer moves. */
  locked: boolean;
  playoff_name: string;
  playoff_type: PlayoffType;
  playoff_type_label: string;
  playoff_status: PlayoffStatus;
  qualification_size: number;
  cutoff_rank: number;
  current_round: number;
  total_rounds: number;
  rounds_remaining: number;
  last_updated: string;
  qualifiers: ProjectedQualifier[];
}

export interface PreviewTournamentMeta {
  status: string;
  current_round: number;
  num_rounds: number;
}

export function derivePlayoffPreview(
  standings: readonly FinalResultsStandingsRow[],
  playoff: PlayoffBundle | null,
  tournament: PreviewTournamentMeta,
  now: string = new Date().toISOString(),
): PlayoffPreview | null {
  if (!playoff) return null;

  const locked = isTournamentCompleted(tournament.status);
  const size = playoff.playoff.bracket_size || playoff.players.length || 0;

  const fromStandings = standings.slice(0, size).map((row) => ({
    rank: row.rank,
    player_id: row.player_id,
    name: row.name,
    score: row.score,
    provisional: !locked,
  }));

  // Once locked, the bracket itself is the source of truth for who qualified.
  const fromBracket = [...playoff.players]
    .sort((a, b) => a.seed - b.seed)
    .map((p) => {
      const row = standings.find((s) => s.player_id === p.player_id);
      return {
        rank: row?.rank ?? p.seed,
        player_id: p.player_id,
        name: p.name,
        score: row?.score ?? p.tournament_score ?? 0,
        provisional: false,
      };
    });

  const qualifiers = locked && fromBracket.length > 0 ? fromBracket : fromStandings;

  return {
    locked,
    playoff_name: playoff.playoff.name,
    playoff_type: playoff.playoff.type,
    playoff_type_label: PLAYOFF_TYPE_LABELS[playoff.playoff.type],
    playoff_status: playoff.playoff.status,
    qualification_size: size,
    cutoff_rank: qualifiers.length ? (qualifiers[qualifiers.length - 1]?.rank ?? size) : size,
    current_round: tournament.current_round,
    total_rounds: tournament.num_rounds,
    rounds_remaining: Math.max(0, tournament.num_rounds - tournament.current_round),
    last_updated: now,
    qualifiers,
  };
}

/** Message shown while the tournament is completed but the playoff is not. */
export const PLAYOFF_RUNNING_MESSAGE =
  "The playoff is still in progress. Official final placings will be available once the playoff concludes.";
