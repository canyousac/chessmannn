/**
 * Module 3 — Opponent history and FIDE absolute criteria [C1-C3].
 * Module 5 — Float history helpers.
 */

import { getColorPreference, hasAbsoluteColorPreference } from "./colors";
import { havePlayed, type EnginePlayer } from "./types";

/** FIDE Article 1.7 — topscorer status only matters in the final round. */
export function isTopscorer(p: EnginePlayer, currentRound: number, totalRounds: number): boolean {
  if (currentRound !== totalRounds || totalRounds <= 0) return false;
  return p.score > (currentRound - 1) * 0.5;
}

/**
 * FIDE absolute criteria.
 * C1: never repeat an opponent.
 * C3: two players who both hold an *absolute* colour preference for the same
 *     colour must not meet. This is absolute in **every** round (Phase 16.1.2,
 *     ADR-0024); the last-round exception applies to topscorers, not to the
 *     rule itself, and topscorer status only exists in the final round.
 */
export function violatesAbsoluteColourPreference(
  p1: EnginePlayer,
  p2: EnginePlayer,
  currentRound = 0,
  totalRounds = 0,
): boolean {
  if (isTopscorer(p1, currentRound, totalRounds) || isTopscorer(p2, currentRound, totalRounds)) {
    return false;
  }
  if (!hasAbsoluteColorPreference(p1) || !hasAbsoluteColorPreference(p2)) return false;
  return getColorPreference(p1) === getColorPreference(p2);
}

/**
 * C1 + C3 combined, as consumed by the bracket layer.
 */
export function meetsAbsoluteCriteria(
  p1: EnginePlayer,
  p2: EnginePlayer,
  previous: Set<string>,
  currentRound = 0,
  totalRounds = 0,
): boolean {
  if (havePlayed(previous, p1, p2)) return false;
  return !violatesAbsoluteColourPreference(p1, p2, currentRound, totalRounds);
}

/** Absolute constraints used by the greedy fallback. */
export function arePlayersCompatible(
  p1: EnginePlayer,
  p2: EnginePlayer,
  previous: Set<string>,
): boolean {
  if (havePlayed(previous, p1, p2)) return false;
  if (hasAbsoluteColorPreference(p1) && hasAbsoluteColorPreference(p2)) {
    if (getColorPreference(p1) === getColorPreference(p2)) return false;
  }
  return true;
}

/** Module 5: record a downfloat, mirroring the reference's sticky flag. */
export function recordDownfloat(p: EnginePlayer, currentRound: number): void {
  p.isMovedDown = true;
  p.floatHistory.push(currentRound);
}

export function previousFloatCount(p: EnginePlayer): number {
  return p.floatHistory.length;
}
