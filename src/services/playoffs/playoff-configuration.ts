import { getPlayoffProvider, type PlayoffProviderCapabilities } from "./playoff-providers";
import type { PlayoffType } from "./playoffs.types";

/**
 * Playoff Configuration Validation (Phase 14.3.1).
 *
 * A required playoff that the configured provider cannot host is NOT a
 * technical failure — it is an incomplete configuration the organizer owns.
 * This module turns provider capabilities plus the qualified field into a
 * reviewable configuration state; it never inspects scores or tiebreaks.
 */

export const PLAYOFF_EVALUATION_STATUSES = [
  "NOT_EVALUATED",
  "NO_PLAYOFF_REQUIRED",
  "READY",
  "CONFIGURATION_REVIEW_REQUIRED",
] as const;
export type PlayoffEvaluationStatus = (typeof PLAYOFF_EVALUATION_STATUSES)[number];

export const PLAYOFF_EVALUATION_STATUS_LABELS: Record<PlayoffEvaluationStatus, string> = {
  NOT_EVALUATED: "Not evaluated",
  NO_PLAYOFF_REQUIRED: "No playoff required",
  READY: "Playoff required",
  CONFIGURATION_REVIEW_REQUIRED: "Configuration review required",
};

export interface PlayoffConfigurationValidation {
  provider: PlayoffType;
  providerLabel: string;
  minPlayers: number;
  maxPlayers: number;
  supportsAutomaticDraft: boolean;
  qualifiedPlayerCount: number;
  /** True when the configured provider can host exactly this field. */
  valid: boolean;
  /** Plain-language explanation of an invalid configuration. */
  reason: string | null;
  /** What the organizer should do next. */
  recommendedAction: string | null;
}

/**
 * Validates the configured provider against the qualified field. Pure.
 * `qualifiedPlayerCount` of 0 means "no playoff required" — always valid.
 */
export function validatePlayoffConfiguration(input: {
  provider?: PlayoffType | null;
  qualifiedPlayerCount: number;
}): PlayoffConfigurationValidation {
  const capabilities: PlayoffProviderCapabilities = getPlayoffProvider(input.provider);
  const count = input.qualifiedPlayerCount;
  const base = {
    provider: capabilities.provider,
    providerLabel: capabilities.label,
    minPlayers: capabilities.minPlayers,
    maxPlayers: capabilities.maxPlayers,
    supportsAutomaticDraft: capabilities.supportsAutomaticDraft,
    qualifiedPlayerCount: count,
  };

  if (count === 0) {
    return { ...base, valid: true, reason: null, recommendedAction: null };
  }

  if (!capabilities.supportsAutomaticDraft) {
    return {
      ...base,
      valid: false,
      reason: `The configured playoff format (${capabilities.label}) cannot be drafted automatically yet.`,
      recommendedAction: "Review the playoff configuration and choose a supported playoff format.",
    };
  }

  if (count < capabilities.minPlayers) {
    return {
      ...base,
      valid: false,
      reason: `${count} qualified ${count === 1 ? "player" : "players"} — ${capabilities.label} needs at least ${capabilities.minPlayers}.`,
      recommendedAction:
        "Review the playoff configuration: widen the qualification criteria or choose a format that supports a smaller field.",
    };
  }

  if (count > capabilities.maxPlayers) {
    return {
      ...base,
      valid: false,
      reason: `${count} players qualified — the configured playoff format (${capabilities.label}) supports up to ${capabilities.maxPlayers}.`,
      recommendedAction: `Review the playoff configuration: select a format that supports ${count} players, or reduce the qualified field to ${capabilities.maxPlayers}.`,
    };
  }

  return { ...base, valid: true, reason: null, recommendedAction: null };
}
