import type { PlayoffBundle, PlayoffMatch } from "@/services/playoffs/playoffs.types";
import { finalMatch } from "@/services/playoffs/progress-playoff";
import {
  CANONICAL_COMPLETED_TOURNAMENT_STATUS,
  isTournamentCompleted,
} from "@/services/tournament/status";
import { PLAYOFF_RUNNING_MESSAGE } from "./playoff-preview";
import type {
  FinalResultRow,
  FinalResultsOptions,
  FinalResults,
  FinalResultsStandingsRow,
  FinalResultsStatus,
  PlayoffExit,
} from "./final-results.types";

/**
 * Pure Final Results engine (Phase 14.1, ADR-0019).
 *
 * Presentation-layer only: it reads the frozen standings and the playoff
 * bracket and produces an ordering. It never mutates either input, never
 * recomputes scores or tiebreaks, and nothing here is persisted. O(n) in the
 * number of players plus matches.
 */

const CHAMPION_TIER = Number.MAX_SAFE_INTEGER;
const RUNNER_UP_TIER = Number.MAX_SAFE_INTEGER - 1;
const NON_QUALIFIER_TIER = -1;

export const PLAYOFF_CONFIGURATION_REVIEW_REASON =
  "A playoff is required to decide the title, and the organizer is reviewing its configuration. Final Results will be published once the playoff is completed.";

export const TOURNAMENT_IN_PROGRESS_REASON =
  "The tournament is still in progress. Final Results will be available after the tournament is completed.";

/** Playoff completion state, decided solely by the final match's winner. */
export function getFinalResultsStatus(playoff: PlayoffBundle | null): FinalResultsStatus {
  if (!playoff) return "standings_only";
  const decider = finalMatch(playoff.rounds.flatMap((r) => r.matches));
  const champion = playoff.playoff.champion_player_id ?? decider?.winner_player_id ?? null;
  if (!champion) return "pending";
  // A champion without a decided final can only happen for a 1-player bracket.
  if (decider && !decider.is_bye && !decider.winner_player_id) return "pending";
  return "final";
}

function matchesOf(playoff: PlayoffBundle): PlayoffMatch[] {
  return playoff.rounds.flatMap((r) => r.matches);
}

function labelForRound(playoff: PlayoffBundle, roundNumber: number | null): string {
  if (roundNumber == null) return "Did not qualify";
  const round = playoff.rounds.find((r) => r.round_number === roundNumber);
  return round ? `Lost in ${round.label}` : `Lost in Round ${roundNumber}`;
}

/**
 * Furthest round each playoff participant appeared in. A bye still counts as
 * "reached" that round, so a bye-advanced player never ranks below someone
 * eliminated earlier.
 */
function furthestRoundByPlayer(playoff: PlayoffBundle): Map<string, number> {
  const reached = new Map<string, number>();
  const bump = (id: string | null, round: number) => {
    if (!id) return;
    const current = reached.get(id);
    if (current == null || round > current) reached.set(id, round);
  };
  for (const match of matchesOf(playoff)) {
    bump(match.white_player_id, match.round_number);
    bump(match.black_player_id, match.round_number);
  }
  return reached;
}

/**
 * Derives the official finishing order.
 *
 * Ranking rules (ADR-0019):
 *  1. Champion is rank 1, runner-up rank 2.
 *  2. Everyone else is ordered by the furthest playoff round they reached.
 *  3. Players knocked out in the same round keep their standings order.
 *  4. Non-qualifiers rank below every playoff participant, in standings order.
 */
export function deriveFinalResults(
  standings: readonly FinalResultsStandingsRow[],
  playoff: PlayoffBundle | null,
  options: FinalResultsOptions = {},
): FinalResults {
  const tournamentStatus = options.tournament_status ?? CANONICAL_COMPLETED_TOURNAMENT_STATUS;
  const status = getFinalResultsStatus(playoff);
  const standingsWinner = standings[0]?.name ?? null;

  // Phase 14.2 — Bug 2: nothing official exists until the tournament itself is
  // completed. No champion, no runner-up, no placings.
  if (!isTournamentCompleted(tournamentStatus)) {
    return {
      status: "pending",
      rows: [],
      has_playoff: Boolean(playoff),
      playoff_name: playoff?.playoff.name ?? null,
      playoff_status: playoff?.playoff.status ?? null,
      champion_name: null,
      runner_up_name: null,
      standings_winner_name: standingsWinner,
      pending_reason: TOURNAMENT_IN_PROGRESS_REASON,
    };
  }

  // Phase 14.3.1 — a required playoff whose configuration is under review must
  // never publish standings as the official result.
  if (!playoff && options.playoff_configuration_review) {
    return {
      status: "configuration_review",
      rows: [],
      has_playoff: false,
      playoff_name: null,
      playoff_status: null,
      champion_name: null,
      runner_up_name: null,
      standings_winner_name: standingsWinner,
      pending_reason: PLAYOFF_CONFIGURATION_REVIEW_REASON,
    };
  }

  if (!playoff) {
    return {
      status,
      rows: standings.map(toRow),
      has_playoff: false,
      playoff_name: null,
      playoff_status: null,
      champion_name: standingsWinner,
      runner_up_name: null,
      standings_winner_name: standingsWinner,
      pending_reason: null,
    };
  }

  const names = new Map(playoff.players.map((p) => [p.player_id, p.name]));
  const decider = finalMatch(matchesOf(playoff));
  const championId = playoff.playoff.champion_player_id ?? decider?.winner_player_id ?? null;
  const runnerUpId =
    decider && championId
      ? decider.white_player_id === championId
        ? decider.black_player_id
        : decider.black_player_id === championId
          ? decider.white_player_id
          : null
      : null;

  const base = {
    has_playoff: true,
    playoff_name: playoff.playoff.name,
    playoff_status: playoff.playoff.status,
    champion_name: championId ? (names.get(championId) ?? null) : null,
    runner_up_name: runnerUpId ? (names.get(runnerUpId) ?? null) : null,
    standings_winner_name: standingsWinner,
  };

  if (status === "pending") {
    return {
      ...base,
      status,
      rows: [],
      champion_name: null,
      runner_up_name: null,
      pending_reason: PLAYOFF_RUNNING_MESSAGE,
    };
  }

  const reached = furthestRoundByPlayer(playoff);

  const ranked = standings
    .map((row, index) => {
      const roundNumber = reached.get(row.player_id) ?? null;
      const qualified = roundNumber != null;
      const isChampion = row.player_id === championId;
      const isRunnerUp = !isChampion && row.player_id === runnerUpId;
      const exit: PlayoffExit = isChampion
        ? { round_number: roundNumber, label: "Champion", tier: CHAMPION_TIER }
        : isRunnerUp
          ? { round_number: roundNumber, label: "Runner-up", tier: RUNNER_UP_TIER }
          : {
              round_number: roundNumber,
              label: labelForRound(playoff, roundNumber),
              tier: qualified ? roundNumber! : NON_QUALIFIER_TIER,
            };
      return { row, index, exit, qualified, isChampion, isRunnerUp };
    })
    .sort((a, b) => b.exit.tier - a.exit.tier || a.row.rank - b.row.rank || a.index - b.index);

  const rows: FinalResultRow[] = ranked.map((entry, i) => ({
    final_rank: i + 1,
    player_id: entry.row.player_id,
    name: entry.row.name,
    rating: entry.row.rating,
    standings_rank: entry.row.rank,
    score: entry.row.score,
    qualified: entry.qualified,
    is_champion: entry.isChampion,
    is_runner_up: entry.isRunnerUp,
    exit: entry.exit,
  }));

  return { ...base, status, rows, pending_reason: null };
}

function toRow(row: FinalResultsStandingsRow, index: number): FinalResultRow {
  return {
    final_rank: index + 1,
    player_id: row.player_id,
    name: row.name,
    rating: row.rating,
    standings_rank: row.rank,
    score: row.score,
    qualified: false,
    is_champion: index === 0,
    is_runner_up: index === 1,
    exit: { round_number: null, label: "—", tier: NON_QUALIFIER_TIER },
  };
}
