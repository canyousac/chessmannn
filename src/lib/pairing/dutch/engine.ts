/**
 * Module 9 — Engine orchestrator.
 *
 * Ports the reference Dutch Swiss control flow: bye assignment, the round-1
 * top-half/bottom-half split, arbiter patterns for rounds 2 and 3, then
 * bracket-by-bracket processing with downfloat propagation.
 */

import {
  greedyPairBracket,
  pairRemainingPlayers,
  processHeterogeneousBracket,
  processHomogeneousBracket,
} from "./brackets";
import { selectByePlayer } from "./bye";
import { assignColorsDutchImproved } from "./colors";
import {
  meetsAbsoluteCriteria,
  recordDownfloat,
  violatesAbsoluteColourPreference,
} from "./history";
import { tryCrossBracketPattern, tryRound3Pattern } from "./patterns";
import type { Pairing } from "./quality";
import {
  avoidNextRoundDeadEnd,
  enforceRoundCoverage,
  enforceThreeColorRule,
  repairRepeatPairings,
  type ForcedRepeat,
  repairColourConflicts,
} from "./repair";
import { ensureBsnAssignments, groupPlayersByScore, sortedScoresDescending } from "./score-groups";
import {
  buildPreviousMatches,
  sortByRating,
  sortByScoreThenPairingNumber,
  type EnginePlayer,
} from "./types";

export interface EngineResult {
  pairings: Pairing[];
  byePlayer: EnginePlayer | null;
  /** Rematches that could not be avoided (empty on a well-formed round). */
  forcedRepeats: ForcedRepeat[];
  /** Boards where FIDE C.11 had to be relaxed. */
  relaxedColorConstraints: number;
  /**
   * Boards where the absolute colour criterion (C3) had to be relaxed because
   * no legal arrangement of the remaining players existed (ADR-0024).
   */
  colourRelaxations: number;
}

export interface EngineOptions {
  /** Scheduled number of rounds; activates the last-round criterion C3. */
  totalRounds?: number;
}

function pairRoundOne(players: EnginePlayer[]): Pairing[] {
  const n = players.length;
  const byRating = sortByRating(players);
  const half = Math.floor(n / 2);
  const s1 = byRating.slice(0, half);
  const s2 = byRating.slice(half);
  const pairings: Pairing[] = [];

  for (let i = 0; i < half; i++) {
    const higher = s1[i];
    const lower = s2[i];
    pairings.push(i % 2 === 0 ? [higher, lower] : [lower, higher]);
  }
  return pairings;
}

function simplifiedPairings(
  players: EnginePlayer[],
  currentRound: number,
  previous: Set<string>,
  totalRounds: number,
): Pairing[] {
  const groups = groupPlayersByScore(players);
  const pairings: Pairing[] = [];
  let unpaired: EnginePlayer[] = [];
  const legal = (a: EnginePlayer, b: EnginePlayer) =>
    meetsAbsoluteCriteria(a, b, previous, currentRound, totalRounds);

  for (const score of sortedScoresDescending(groups)) {
    const groupPlayers = [...(groups.get(score) ?? []), ...unpaired];
    unpaired = [];
    if (groupPlayers.length <= 1) {
      unpaired.push(...groupPlayers);
      continue;
    }
    groupPlayers.sort((a, b) => b.rating - a.rating || a.pairingNumber - b.pairingNumber);

    let i = 0;
    while (i + 1 < groupPlayers.length) {
      const p1 = groupPlayers[i];
      const p2 = groupPlayers[i + 1];
      if (legal(p1, p2)) {
        pairings.push(assignColorsDutchImproved(p1, p2, currentRound));
        i += 2;
        continue;
      }
      let paired = false;
      for (let j = i + 2; j < groupPlayers.length; j++) {
        const p3 = groupPlayers[j];
        if (legal(p1, p3)) {
          pairings.push(assignColorsDutchImproved(p1, p3, currentRound));
          groupPlayers.splice(j, 1);
          paired = true;
          break;
        }
      }
      if (!paired) unpaired.push(p1);
      i += 1;
    }
    if (i < groupPlayers.length) unpaired.push(groupPlayers[i]);
  }

  pairings.push(
    ...pairRemainingPlayers(unpaired, previous, { currentRound, totalRounds }).pairings,
  );
  return pairings;
}

function computeDutchPairings(
  players: EnginePlayer[],
  currentRound: number,
  previous: Set<string>,
  totalRounds: number,
): Pairing[] {
  const sorted = sortByScoreThenPairingNumber(players);
  ensureBsnAssignments(sorted);

  const groups = groupPlayersByScore(sorted);
  const sortedScores = sortedScoresDescending(groups);

  if (currentRound === 2 && sortedScores.length === 2) {
    const high = groups.get(sortedScores[0]) ?? [];
    const low = groups.get(sortedScores[1]) ?? [];
    if (high.length === low.length) {
      const cross = tryCrossBracketPattern(high, low, previous);
      if (cross) return cross;
    }
  }

  if (currentRound === 3) {
    const special = tryRound3Pattern(groups, sortedScores, previous);
    if (special) return special;
  }

  const pairings: Pairing[] = [];
  let movedDown: EnginePlayer[] = [];

  for (const score of sortedScores) {
    const residents = groups.get(score) ?? [];
    const bracketPlayers = [...movedDown, ...residents];
    movedDown = [];
    if (bracketPlayers.length === 0) continue;

    const m0 = bracketPlayers.length - residents.length;
    const maxPairs = Math.min(Math.floor(bracketPlayers.length / 2), residents.length);
    const m1 = Math.min(m0, residents.length, maxPairs);

    bracketPlayers.forEach((p, i) => {
      p.bsn = i + 1;
    });

    const result =
      m0 === 0
        ? processHomogeneousBracket(bracketPlayers, previous, currentRound, totalRounds)
        : processHeterogeneousBracket(
            bracketPlayers,
            residents,
            m1,
            previous,
            currentRound,
            totalRounds,
          );

    pairings.push(...result.pairings);
    for (const player of result.remaining) recordDownfloat(player, currentRound);
    movedDown = result.remaining;
  }

  if (movedDown.length > 0) {
    pairings.push(
      ...pairRemainingPlayers(movedDown, previous, { currentRound, totalRounds }).pairings,
    );
  }

  return pairings;
}

/**
 * Entry point: create Dutch Swiss pairings for one round.
 *
 * Invariants guaranteed for every field size (Phase 16.1, ADR-0023):
 *  - the bye is chosen before any pairing path runs, so an odd field always
 *    has exactly one bye and an even field none;
 *  - every active non-bye player appears on exactly one board;
 *  - rematches are eliminated unless mathematically unavoidable, in which case
 *    they are reported in `forcedRepeats`.
 */
export function createDutchSwissPairings(
  players: EnginePlayer[],
  currentRound: number,
  options: EngineOptions = {},
): EngineResult {
  const totalRounds = options.totalRounds ?? 0;
  const activePlayers = players.filter((p) => p.isActive);
  const previous = buildPreviousMatches(activePlayers);

  const sorted = sortByScoreThenPairingNumber(activePlayers);
  let byePlayer: EnginePlayer | null = null;
  // The bye is removed from the field before any pairing path runs; the
  // simplified large-field path previously ran first and dropped a player.
  if (sorted.length % 2 === 1) {
    byePlayer = selectByePlayer(sorted);
    if (byePlayer) {
      const idx = sorted.indexOf(byePlayer);
      if (idx >= 0) sorted.splice(idx, 1);
    }
  }

  let raw: Pairing[];
  if (sorted.length === 0) {
    raw = [];
  } else if (currentRound === 1) {
    raw = pairRoundOne(sorted);
  } else if (sorted.length > 50 && currentRound > 5) {
    raw = simplifiedPairings(sorted, currentRound, previous, totalRounds);
  } else {
    raw = computeDutchPairings(sorted, currentRound, previous, totalRounds);
  }

  const context = { currentRound, totalRounds };
  const covered = enforceRoundCoverage(sorted, raw, previous, context);
  const repaired = repairRepeatPairings(covered.pairings, previous, context);
  const colourFixed = repairColourConflicts(repaired.pairings, previous, context);
  const lookahead = avoidNextRoundDeadEnd(sorted, colourFixed.pairings, previous, context);
  const colored = enforceThreeColorRule(lookahead);

  // Counted on the final board set so passes never double-count.
  const colourRelaxations = colored.pairings.filter(([w, b]) =>
    violatesAbsoluteColourPreference(w, b, currentRound, totalRounds),
  ).length;

  return {
    pairings: colored.pairings,
    byePlayer,
    forcedRepeats: repaired.forcedRepeats,
    relaxedColorConstraints: colored.relaxed,
    colourRelaxations,
  };
}

export { greedyPairBracket };
