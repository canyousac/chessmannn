/**
 * Module 8b — Post-generation validation of a round's pairings.
 *
 * These are safety checks over the engine output. They never mutate the
 * proposal; the caller decides how to surface violations.
 */

import type { Pairing } from "./quality";
import { getColorPreference, hasAbsoluteColorPreference } from "./colors";
import { havePlayed, type EnginePlayer } from "./types";

export interface ValidationIssue {
  code:
    | "duplicate_player"
    | "repeat_opponent"
    | "inactive_player"
    | "bye_repeat"
    | "bye_inactive"
    | "unpaired_player"
    | "color_conflict"
    | "board_numbering";
  message: string;
  /**
   * "error" marks an absolute FIDE violation the round must never contain.
   * "warning" marks a relative criterion (e.g. colour preferences) that may be
   * unavoidable in small or heavily constrained fields.
   */
  severity: "error" | "warning";
}

export interface ValidationInput {
  players: EnginePlayer[];
  pairings: Pairing[];
  byePlayer: EnginePlayer | null;
  boards?: number[];
}

export function validatePairings(input: ValidationInput): ValidationIssue[] {
  const { players, pairings, byePlayer } = input;
  const issues: ValidationIssue[] = [];
  const previous = new Set<string>();
  for (const p of players) for (const o of p.opponents) previous.add([p.id, o].sort().join("|"));

  const seen = new Set<string>();
  for (const [white, black] of pairings) {
    for (const p of [white, black]) {
      if (seen.has(p.id)) {
        issues.push({
          code: "duplicate_player",
          message: `${p.name} appears in more than one pairing`,
          severity: "error",
        });
      }
      seen.add(p.id);
      if (!p.isActive) {
        issues.push({
          code: "inactive_player",
          message: `${p.name} is withdrawn but was paired`,
          severity: "error",
        });
      }
    }
    if (havePlayed(previous, white, black)) {
      issues.push({
        code: "repeat_opponent",
        message: `${white.name} and ${black.name} have already met`,
        severity: "error",
      });
    }
    if (
      hasAbsoluteColorPreference(white) &&
      hasAbsoluteColorPreference(black) &&
      getColorPreference(white) === getColorPreference(black)
    ) {
      issues.push({
        code: "color_conflict",
        message: `${white.name} and ${black.name} share an absolute colour preference`,
        severity: "warning",
      });
    }
  }

  if (byePlayer) {
    if (seen.has(byePlayer.id)) {
      issues.push({
        code: "duplicate_player",
        message: `${byePlayer.name} has a bye and a pairing`,
        severity: "error",
      });
    }
    seen.add(byePlayer.id);
    if (byePlayer.hasReceivedBye) {
      issues.push({
        code: "bye_repeat",
        message: `${byePlayer.name} already received a bye`,
        severity: "error",
      });
    }
    if (!byePlayer.isActive) {
      issues.push({
        code: "bye_inactive",
        message: `${byePlayer.name} is withdrawn`,
        severity: "error",
      });
    }
  }

  for (const p of players) {
    if (p.isActive && !seen.has(p.id)) {
      issues.push({
        code: "unpaired_player",
        message: `${p.name} was not paired`,
        severity: "error",
      });
    }
  }

  if (input.boards) {
    const expected = input.boards.map((_, i) => i + 1).join(",");
    if (input.boards.join(",") !== expected) {
      issues.push({
        code: "board_numbering",
        message: "Boards must be numbered 1..N in order",
        severity: "error",
      });
    }
  }

  return issues;
}
