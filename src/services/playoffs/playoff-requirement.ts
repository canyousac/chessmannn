import { isTournamentCompleted } from "@/services/tournament/status";
import { PLAYOFF_PURPOSE_LABELS, type PlayoffPurpose, type PlayoffType } from "./playoffs.types";
import {
  validatePlayoffConfiguration,
  type PlayoffConfigurationValidation,
  type PlayoffEvaluationStatus,
} from "./playoff-configuration";

/**
 * Automatic Playoff Requirement Evaluation (Phase 14.3, ADR-0020).
 *
 * A playoff configuration means the tournament SUPPORTS a playoff — never that
 * one must be played. This module decides, deterministically, whether the
 * configured regulations actually require one.
 *
 * Single source of truth: the Standings Engine. This service consumes the
 * ranking metadata it publishes (`rank`, `rank_group`, `is_rank_resolved`) and
 * MUST NOT compare raw scores, recompute Buchholz / Sonneborn-Berger / direct
 * encounter, or implement any ranking logic of its own.
 */

/** The slice of a standings row this service is allowed to look at. */
export interface RankedStandingsRow {
  rank: number;
  player_id: string;
  name: string;
  score: number;
  rank_group: number;
  is_rank_resolved: boolean;
}

export interface PlayoffRequirementConfig {
  purpose: PlayoffPurpose;
  /** Qualifier purpose: how many players advance. Defaults to 4. */
  qualification_size?: number;
  /** Placement purpose: the finishing positions that must be exact. */
  placements?: number[];
  /**
   * Configured playoff provider. Capacity comes from the provider registry —
   * this service never hard-codes bracket sizes (Phase 14.3.1).
   */
  provider?: PlayoffType;
}

export interface QualifiedPlayer {
  player_id: string;
  name: string;
  rank: number;
  score: number;
}

export interface PlayoffRequirementEvaluation {
  purpose: PlayoffPurpose;
  /** False when the tournament is not completed yet — nothing is decided. */
  evaluated: boolean;
  required: boolean;
  reason: string;
  /** Locked qualifier ids, in standings order. Empty when not required. */
  qualifiedPlayers: string[];
  qualified: QualifiedPlayer[];
  /** Ranks the configured tiebreak sequence could not resolve. */
  unresolved_ranks: number[];
  /** Provider capability check for the qualified field (Phase 14.3.1). */
  configuration: PlayoffConfigurationValidation;
  /** Shorthand for `configuration.valid`. A draft is created only when true. */
  configurationValid: boolean;
  /** Workflow state the organizer and the public page render. */
  status: PlayoffEvaluationStatus;
  evaluated_at: string;
}

export interface PlayoffRequirementInput {
  tournament: { status: string };
  standings: readonly RankedStandingsRow[];
  config: PlayoffRequirementConfig;
}

const DEFAULT_QUALIFICATION_SIZE = 4;
const DEFAULT_PLACEMENTS = [1, 2, 3];

function toQualified(rows: readonly RankedStandingsRow[]): QualifiedPlayer[] {
  return rows.map((r) => ({
    player_id: r.player_id,
    name: r.name,
    rank: r.rank,
    score: r.score,
  }));
}

function groupOf(
  standings: readonly RankedStandingsRow[],
  row: RankedStandingsRow,
): RankedStandingsRow[] {
  return standings.filter((r) => r.rank_group === row.rank_group);
}

function names(rows: readonly RankedStandingsRow[]): string {
  return rows.map((r) => r.name).join(", ");
}

function result(
  config: PlayoffRequirementConfig,
  evaluatedAt: string,
  partial: {
    required: boolean;
    reason: string;
    qualified?: RankedStandingsRow[];
    unresolved_ranks?: number[];
  },
): PlayoffRequirementEvaluation {
  const qualified = partial.required ? (partial.qualified ?? []) : [];
  const configuration = validatePlayoffConfiguration({
    provider: config.provider,
    qualifiedPlayerCount: qualified.length,
  });
  return {
    purpose: config.purpose,
    evaluated: true,
    required: partial.required,
    reason: partial.reason,
    qualifiedPlayers: qualified.map((r) => r.player_id),
    qualified: toQualified(qualified),
    unresolved_ranks: partial.unresolved_ranks ?? [],
    configuration,
    configurationValid: configuration.valid,
    status: !partial.required
      ? "NO_PLAYOFF_REQUIRED"
      : configuration.valid
        ? "READY"
        : "CONFIGURATION_REVIEW_REQUIRED",
    evaluated_at: evaluatedAt,
  };
}

/**
 * Pure, deterministic evaluation. `now` is injected so reports and tests get a
 * stable timestamp.
 */
export function evaluatePlayoffRequirement(
  input: PlayoffRequirementInput,
  now: Date = new Date(),
): PlayoffRequirementEvaluation {
  const evaluatedAt = now.toISOString();
  const { standings, config } = input;

  if (!isTournamentCompleted(input.tournament.status)) {
    return {
      purpose: config.purpose,
      evaluated: false,
      required: false,
      reason: "The tournament is still running — playoff requirement is evaluated once it ends.",
      qualifiedPlayers: [],
      qualified: [],
      unresolved_ranks: [],
      configuration: validatePlayoffConfiguration({
        provider: config.provider,
        qualifiedPlayerCount: 0,
      }),
      configurationValid: true,
      status: "NOT_EVALUATED",
      evaluated_at: evaluatedAt,
    };
  }

  if (standings.length < 2) {
    return result(config, evaluatedAt, {
      required: false,
      reason: "Not enough players in the final standings to require a playoff.",
    });
  }

  switch (config.purpose) {
    case "qualifier":
      return evaluateQualifier(standings, config, evaluatedAt);
    case "placement":
      return evaluatePlacement(standings, config, evaluatedAt);
    case "champion":
    case "custom":
    default:
      return evaluateChampion(standings, config, evaluatedAt);
  }
}

function evaluateChampion(
  standings: readonly RankedStandingsRow[],
  config: PlayoffRequirementConfig,
  evaluatedAt: string,
): PlayoffRequirementEvaluation {
  const leader = standings[0];
  const suffix =
    config.purpose === "custom"
      ? ` (${PLAYOFF_PURPOSE_LABELS.custom} regulations fall back to the title rule.)`
      : "";

  if (leader.is_rank_resolved) {
    return result(config, evaluatedAt, {
      required: false,
      reason: `Rank 1 is uniquely determined by the configured tiebreaks — ${leader.name} is the champion.${suffix}`,
    });
  }

  const tied = groupOf(standings, leader);
  return result(config, evaluatedAt, {
    required: true,
    reason: `${tied.length} players remain level for rank 1 after every configured tiebreak: ${names(tied)}.${suffix}`,
    qualified: tied,
    unresolved_ranks: [leader.rank],
  });
}

function evaluateQualifier(
  standings: readonly RankedStandingsRow[],
  config: PlayoffRequirementConfig,
  evaluatedAt: string,
): PlayoffRequirementEvaluation {
  const size = Math.max(1, config.qualification_size ?? DEFAULT_QUALIFICATION_SIZE);

  if (size >= standings.length) {
    return result(config, evaluatedAt, {
      required: false,
      reason: `Every player qualifies (${standings.length} players for ${size} places) — no cutoff to break.`,
    });
  }

  const lastIn = standings[size - 1];
  const firstOut = standings[size];

  if (lastIn.rank_group !== firstOut.rank_group) {
    return result(config, evaluatedAt, {
      required: false,
      reason: `The qualification cutoff at place ${size} is uniquely determined by the configured tiebreaks.`,
    });
  }

  const contested = groupOf(standings, lastIn);
  return result(config, evaluatedAt, {
    required: true,
    reason: `${contested.length} players are level across the qualification cutoff at place ${size}: ${names(contested)}.`,
    qualified: contested,
    unresolved_ranks: [lastIn.rank],
  });
}

function evaluatePlacement(
  standings: readonly RankedStandingsRow[],
  config: PlayoffRequirementConfig,
  evaluatedAt: string,
): PlayoffRequirementEvaluation {
  const positions = (config.placements ?? DEFAULT_PLACEMENTS)
    .filter((p) => Number.isInteger(p) && p >= 1 && p <= standings.length)
    .sort((a, b) => a - b);

  if (positions.length === 0) {
    return result(config, evaluatedAt, {
      required: false,
      reason: "No placement positions are configured for this tournament.",
    });
  }

  const unresolvedGroups = new Map<number, RankedStandingsRow[]>();
  for (const position of positions) {
    const row = standings[position - 1];
    if (row.is_rank_resolved) continue;
    unresolvedGroups.set(row.rank_group, groupOf(standings, row));
  }

  if (unresolvedGroups.size === 0) {
    return result(config, evaluatedAt, {
      required: false,
      reason: `Placements ${positions.join(", ")} are uniquely determined by the configured tiebreaks.`,
    });
  }

  const contested = standings.filter((r) => unresolvedGroups.has(r.rank_group));
  const unresolvedRanks = [...new Set(contested.map((r) => r.rank))].sort((a, b) => a - b);
  return result(config, evaluatedAt, {
    required: true,
    reason: `Placement${unresolvedRanks.length > 1 ? "s" : ""} ${unresolvedRanks.join(", ")} cannot be uniquely determined after every configured tiebreak: ${names(contested)}.`,
    qualified: contested,
    unresolved_ranks: unresolvedRanks,
  });
}

/**
 * Derives the evaluation config from an existing playoff (or its absence).
 * Shared by the organizer sync and the public tournament page so both render
 * the same configuration state (Phase 14.3.1).
 */
export function playoffRequirementConfigFor(
  playoff: {
    playoff: { purpose: PlayoffPurpose; type: PlayoffType };
    players: readonly unknown[];
  } | null,
): PlayoffRequirementConfig {
  return {
    purpose: playoff?.playoff.purpose ?? "champion",
    qualification_size: playoff?.players.length,
    placements: undefined,
    provider: playoff?.playoff.type,
  };
}
