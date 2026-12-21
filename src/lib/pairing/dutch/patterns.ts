/**
 * Module 7c — Special-case FIDE arbiter patterns used by the reference engine
 * for round 2 (cross bracket) and round 3 (within bracket high-low).
 */

import { assignColorsFide } from "./colors";
import type { Pairing } from "./quality";
import { havePlayed, sortByRating, type EnginePlayer } from "./types";

export function tryCrossBracketPattern(
  highScorers: EnginePlayer[],
  lowScorers: EnginePlayer[],
  previous: Set<string>,
): Pairing[] | null {
  if (highScorers.length !== lowScorers.length || highScorers.length !== 8) return null;

  const high = sortByRating(highScorers);
  const low = sortByRating(lowScorers);
  const highPairs: Array<[number, number]> = [
    [0, 5],
    [4, 1],
    [2, 7],
    [6, 3],
  ];
  const lowPairs: Array<[number, number]> = [
    [5, 0],
    [1, 4],
    [7, 2],
    [3, 6],
  ];

  const pairings: Pairing[] = [];
  for (const [group, indices] of [
    [high, highPairs],
    [low, lowPairs],
  ] as Array<[EnginePlayer[], Array<[number, number]>]>) {
    for (const [i, j] of indices) {
      if (i < group.length && j < group.length) {
        const p1 = group[i];
        const p2 = group[j];
        if (!havePlayed(previous, p1, p2)) pairings.push(assignColorsFide(p1, p2));
      }
    }
  }

  return pairings.length === 8 ? pairings : null;
}

export function tryRound3Pattern(
  scoreGroups: Map<number, EnginePlayer[]>,
  sortedScores: number[],
  previous: Set<string>,
): Pairing[] | null {
  const pairings: Pairing[] = [];

  for (const score of sortedScores) {
    const bracket = scoreGroups.get(score) ?? [];
    if (bracket.length % 2 !== 0) continue;
    const byRating = sortByRating(bracket);

    if (bracket.length === 8 && score === 1) {
      const patternIndices: Array<[number, number]> = [
        [4, 0],
        [1, 5],
        [6, 2],
        [3, 7],
      ];
      for (const [i, j] of patternIndices) {
        if (i < byRating.length && j < byRating.length) {
          const p1 = byRating[i];
          const p2 = byRating[j];
          if (havePlayed(previous, p1, p2)) return null;
          pairings.push(assignColorsFide(p1, p2));
        }
      }
      continue;
    }

    let left = 0;
    let right = byRating.length - 1;
    while (left < right) {
      const p1 = byRating[left];
      const p2 = byRating[right];
      if (havePlayed(previous, p1, p2)) return null;
      pairings.push(assignColorsFide(p1, p2));
      left += 1;
      right -= 1;
    }
  }

  return pairings.length === 8 ? pairings : null;
}
