/**
 * Module 7b — Bracket pair generation (homogeneous and heterogeneous).
 */

import {
  assignColorsDutchImproved,
  assignColorsFide,
  colorsSatisfyFidePreferences,
} from "./colors";
import {
  arePlayersCompatible,
  meetsAbsoluteCriteria,
  violatesAbsoluteColourPreference,
} from "./history";
import { ensureBsnAssignments } from "./score-groups";
import { selectBestConfiguration, type BracketConfiguration, type Pairing } from "./quality";
import {
  generateMdpExchanges,
  generateResidentExchanges,
  generateS2Transpositions,
} from "./transpositions";
import { havePlayed, type EnginePlayer } from "./types";

export interface BracketResult {
  pairings: Pairing[];
  remaining: EnginePlayer[];
}

/** Round context needed by the colour-aware terminal fallback (ADR-0024). */
export interface RemainderContext {
  currentRound?: number;
  totalRounds?: number;
}

export interface RemainderResult {
  pairings: Pairing[];
  /** Boards where the absolute colour criterion had to be relaxed. */
  colourRelaxations: number;
}

function optimalConfigLimit(bracketSize: number): number {
  if (bracketSize <= 6) return 50;
  if (bracketSize <= 12) return 25;
  if (bracketSize <= 20) return 15;
  return 10;
}

/** Evaluate one S1 vs S2 alignment. */
export function tryBracketConfiguration(
  s1: EnginePlayer[],
  s2: EnginePlayer[],
  previous: Set<string>,
  currentRound: number,
  name: string,
  totalRounds = 0,
): BracketConfiguration {
  const pairings: Pairing[] = [];
  const unpaired: EnginePlayer[] = [];
  let colorViolations = 0;
  const minPairs = Math.min(s1.length, s2.length);

  for (let i = 0; i < minPairs; i++) {
    const p1 = s1[i];
    const p2 = s2[i];
    if (!meetsAbsoluteCriteria(p1, p2, previous, currentRound, totalRounds)) {
      unpaired.push(p1, p2);
      continue;
    }
    const [white, black] = assignColorsFide(p1, p2);
    pairings.push([white, black]);
    if (!colorsSatisfyFidePreferences(white, black)) colorViolations += 1;
  }
  for (let i = minPairs; i < s1.length; i++) unpaired.push(s1[i]);
  for (let i = minPairs; i < s2.length; i++) unpaired.push(s2[i]);

  return { name, pairings, unpaired, pairedCount: pairings.length, colorViolations };
}

/** Fallback greedy pairing used when no configuration is acceptable. */
export function greedyPairBracket(bracket: EnginePlayer[], previous: Set<string>): BracketResult {
  const pairings: Pairing[] = [];
  const remaining = bracket.slice();
  const floaters: EnginePlayer[] = [];

  while (remaining.length >= 2) {
    const p1 = remaining.shift() as EnginePlayer;
    let paired = false;
    for (let i = 0; i < remaining.length; i++) {
      const p2 = remaining[i];
      if (arePlayersCompatible(p1, p2, previous)) {
        const [white, black] = assignColorsDutchImproved(p1, p2, 99);
        pairings.push([white, black]);
        remaining.splice(i, 1);
        paired = true;
        break;
      }
    }
    // Reference-defect fix: an unpairable player must float, not vanish.
    if (!paired) floaters.push(p1);
  }
  return { pairings, remaining: [...floaters, ...remaining] };
}

/** Homogeneous bracket (all residents share a score). */
export function processHomogeneousBracket(
  bracket: EnginePlayer[],
  previous: Set<string>,
  currentRound: number,
  totalRounds = 0,
): BracketResult {
  if (bracket.length <= 1) return { pairings: [], remaining: bracket };

  ensureBsnAssignments(bracket);

  const maxPairs = Math.floor(bracket.length / 2);
  const s1 = bracket.slice(0, maxPairs);
  const s2 = bracket.slice(maxPairs);

  const maxConfigs = optimalConfigLimit(bracket.length);
  let configsTried = 0;
  let bestConfig: BracketConfiguration | null = null;
  let bestScore = -1;

  const config1 = tryBracketConfiguration(s1, s2, previous, currentRound, "standard", totalRounds);
  if (config1.pairedCount === maxPairs && config1.colorViolations === 0) {
    return { pairings: config1.pairings, remaining: config1.unpaired };
  }
  if (config1.pairedCount > bestScore) {
    bestConfig = config1;
    bestScore = config1.pairedCount;
  }
  configsTried += 1;

  if (configsTried < maxConfigs && bestScore < maxPairs) {
    const transpositions = generateS2Transpositions(s2, s1.length);
    const limit = Math.min(transpositions.length, maxConfigs - configsTried);
    for (let i = 0; i < limit; i++) {
      const config = tryBracketConfiguration(
        s1,
        transpositions[i],
        previous,
        currentRound,
        `s2_trans_${i}`,
        totalRounds,
      );
      if (config.pairedCount === maxPairs && config.colorViolations === 0) {
        return { pairings: config.pairings, remaining: config.unpaired };
      }
      if (
        config.pairedCount > bestScore ||
        (config.pairedCount === bestScore &&
          config.colorViolations < (bestConfig?.colorViolations ?? Infinity))
      ) {
        bestConfig = config;
        bestScore = config.pairedCount;
      }
      configsTried += 1;
    }
  }

  if (configsTried < maxConfigs && bestScore < maxPairs && bracket.length <= 16) {
    const exchanges = generateResidentExchanges(s1, s2);
    const limit = Math.min(exchanges.length, maxConfigs - configsTried);
    for (let i = 0; i < limit; i++) {
      const [s1Variant, s2Variant] = exchanges[i];
      const config = tryBracketConfiguration(
        s1Variant,
        s2Variant,
        previous,
        currentRound,
        `exchange_${i}`,
        totalRounds,
      );
      if (config.pairedCount === maxPairs && config.colorViolations === 0) {
        return { pairings: config.pairings, remaining: config.unpaired };
      }
      if (
        config.pairedCount > bestScore ||
        (config.pairedCount === bestScore &&
          config.colorViolations < (bestConfig?.colorViolations ?? Infinity))
      ) {
        bestConfig = config;
        bestScore = config.pairedCount;
      }
      configsTried += 1;
    }
  }

  if (bestConfig && bestConfig.pairedCount >= maxPairs * 0.75) {
    return { pairings: bestConfig.pairings, remaining: bestConfig.unpaired };
  }
  return greedyPairBracket(bracket, previous);
}

function evaluateHeterogeneousConfiguration(
  s1: EnginePlayer[],
  s2: EnginePlayer[],
  limbo: EnginePlayer[],
  previous: Set<string>,
  currentRound: number,
  name: string,
  totalRounds = 0,
): BracketConfiguration | null {
  const mdpPairings: Pairing[] = [];
  const m1 = s1.length;

  for (let i = 0; i < Math.min(m1, s2.length); i++) {
    const p1 = s1[i];
    const p2 = s2[i];
    if (!meetsAbsoluteCriteria(p1, p2, previous, currentRound, totalRounds)) return null;
    mdpPairings.push(assignColorsFide(p1, p2));
  }

  const remainder = processHomogeneousBracket(s2.slice(m1), previous, currentRound, totalRounds);
  const allPairings = [...mdpPairings, ...remainder.pairings];
  const allUnpaired = [...remainder.remaining, ...limbo];

  return {
    name,
    pairings: allPairings,
    unpaired: allUnpaired,
    pairedCount: allPairings.length,
    colorViolations: allPairings.filter(([a, b]) => !colorsSatisfyFidePreferences(a, b)).length,
    scoreDiffTotal: allPairings.reduce((sum, [a, b]) => sum + Math.abs(a.score - b.score), 0),
    downfloaters: allUnpaired.length,
  };
}

/** Heterogeneous bracket (moved-down players plus residents). */
export function processHeterogeneousBracket(
  bracket: EnginePlayer[],
  residents: EnginePlayer[],
  m1: number,
  previous: Set<string>,
  currentRound: number,
  totalRounds = 0,
): BracketResult {
  ensureBsnAssignments([...bracket, ...residents]);

  const s1 = bracket.slice(0, m1);
  const s2 = residents.slice();
  // MDPs are the players moved down into this bracket during the current
  // round (bracket = movedDown ++ residents). The reference used a sticky
  // "ever floated" flag, which mis-classified residents as Limbo (ADR-0011).
  const m0 = bracket.length - residents.length;
  const limbo = m0 > m1 ? bracket.slice(m1, m0) : [];

  const configurations: BracketConfiguration[] = [];
  const maxConfigs = bracket.length > 12 ? 10 : 20;

  const original = evaluateHeterogeneousConfiguration(
    s1,
    s2,
    limbo,
    previous,
    currentRound,
    "original",
    totalRounds,
  );
  if (original) configurations.push(original);

  if (configurations.length < maxConfigs) {
    const transpositions = generateS2Transpositions(s2, m1).slice(0, 5);
    for (let i = 0; i < transpositions.length; i++) {
      if (configurations.length >= maxConfigs) break;
      const config = evaluateHeterogeneousConfiguration(
        s1,
        transpositions[i],
        limbo,
        previous,
        currentRound,
        `mdp_trans_${i}`,
        totalRounds,
      );
      if (config) configurations.push(config);
    }
  }

  if (configurations.length < maxConfigs && limbo.length > 0 && bracket.length <= 16) {
    const exchanges = generateMdpExchanges(s1, limbo).slice(0, 5);
    for (let i = 0; i < exchanges.length; i++) {
      if (configurations.length >= maxConfigs) break;
      const [newS1, newLimbo] = exchanges[i];
      const config = evaluateHeterogeneousConfiguration(
        newS1,
        s2,
        newLimbo,
        previous,
        currentRound,
        `mdp_exchange_${i}`,
        totalRounds,
      );
      if (config) configurations.push(config);
    }
  }

  const best = selectBestConfiguration(configurations);
  // Reference-defect fix: `unpaired` already includes Limbo. The reference
  // appended it a second time, which duplicated players into the next bracket
  // and could produce self-pairs or repeated boards (see ADR-0011).
  if (best) return { pairings: best.pairings, remaining: best.unpaired };
  return greedyPairBracket(bracket, previous);
}

/**
 * Deterministic, budgeted backtracking perfect matching over the remainder
 * pool. Phase 1 forbids rematches *and* absolute colour conflicts; phase 2
 * keeps the rematch ban and relaxes colour only if phase 1 has no solution.
 * Returns null when neither phase completes within the budget.
 *
 * Phase 16.2 (ADR-0025): the free-slot lookup is a forward scan from the
 * parent's index instead of `used.indexOf(false)` over the whole array. The DFS
 * always picks the *lowest* free index, so every index below the parent's pick
 * is necessarily used and the forward scan returns the identical index.
 */
function matchRemainder(
  pool: EnginePlayer[],
  previous: Set<string>,
  currentRound: number,
  totalRounds: number,
  nodeBudget = 200_000,
): { pairs: Array<[EnginePlayer, EnginePlayer]>; colourRelaxations: number } | null {
  if (pool.length === 0 || pool.length % 2 !== 0) return null;
  const ordered = [...pool].sort(
    (a, b) => b.score - a.score || a.pairingNumber - b.pairingNumber || a.id.localeCompare(b.id),
  );

  for (const requireColour of [true, false]) {
    const used = new Array<boolean>(ordered.length).fill(false);
    const result: Array<[EnginePlayer, EnginePlayer]> = [];
    let nodes = 0;

    const search = (from: number): boolean => {
      if (nodes++ > nodeBudget) return false;
      let i = from;
      while (i < ordered.length && used[i]) i += 1;
      if (i >= ordered.length) return true;
      used[i] = true;
      for (let j = i + 1; j < ordered.length; j++) {
        if (used[j]) continue;
        if (havePlayed(previous, ordered[i], ordered[j])) continue;
        if (
          requireColour &&
          violatesAbsoluteColourPreference(ordered[i], ordered[j], currentRound, totalRounds)
        ) {
          continue;
        }
        used[j] = true;
        result.push([ordered[i], ordered[j]]);
        if (search(i + 1)) return true;
        result.pop();
        used[j] = false;
      }
      used[i] = false;
      return false;
    };

    if (search(0)) {
      const colourRelaxations = result.filter(([a, b]) =>
        violatesAbsoluteColourPreference(a, b, currentRound, totalRounds),
      ).length;
      return { pairs: result, colourRelaxations };
    }
  }
  return null;
}

/**
 * Last-resort pairing of final downfloaters.
 *
 * Phase 16.1.2 (ADR-0024): the fallback is colour-aware. Partners are searched
 * in strictly decreasing legality — (1) no rematch and no absolute colour
 * conflict, (2) no rematch with the colour criterion relaxed, (3) rematch
 * without a colour conflict, (4) rematch with the colour criterion relaxed —
 * so colour legality is only given up when no legal partner exists at all.
 * Every relaxation is counted and surfaced by the engine, never hidden.
 */
export function pairRemainingPlayers(
  players: EnginePlayer[],
  previous: Set<string>,
  context: RemainderContext = {},
): RemainderResult {
  const { currentRound = 0, totalRounds = 0 } = context;
  const pairings: Pairing[] = [];
  const remaining = players.slice();
  let colourRelaxations = 0;

  // Prefer an exhaustive colour-legal matching of the whole pool; the greedy
  // tiers below only run when no such arrangement exists (or the pool is too
  // large to enumerate within the budget).
  if (remaining.length >= 2 && remaining.length % 2 === 0 && remaining.length <= 200) {
    const matched = matchRemainder(remaining, previous, currentRound, totalRounds);
    if (matched) {
      return {
        pairings: matched.pairs.map(([a, b]) => assignColorsDutchImproved(a, b, 99)),
        colourRelaxations: matched.colourRelaxations,
      };
    }
  }

  const tiers: Array<{ allowRepeat: boolean; allowColourConflict: boolean }> = [
    { allowRepeat: false, allowColourConflict: false },
    { allowRepeat: false, allowColourConflict: true },
    { allowRepeat: true, allowColourConflict: false },
    { allowRepeat: true, allowColourConflict: true },
  ];

  while (remaining.length >= 2) {
    const p1 = remaining.shift() as EnginePlayer;
    let bestIdx: number | null = null;
    let relaxedColour = false;

    // Phase 16.2 (ADR-0025): both predicates are pure functions of (p1, p2) and
    // the tier loop re-evaluated them for every candidate up to four times. The
    // first tier already scans the whole array, so computing them once per
    // candidate is never extra work — and the remaining tiers become free.
    const n = remaining.length;
    const played = new Uint8Array(n);
    const conflicts = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const p2 = remaining[i];
      played[i] = havePlayed(previous, p1, p2) ? 1 : 0;
      conflicts[i] = violatesAbsoluteColourPreference(p1, p2, currentRound, totalRounds) ? 1 : 0;
    }

    for (const tier of tiers) {
      let bestDiff = Infinity;
      for (let i = 0; i < n; i++) {
        if (!tier.allowRepeat && played[i] === 1) continue;
        const conflict = conflicts[i] === 1;
        if (!tier.allowColourConflict && conflict) continue;
        const diff = Math.abs(p1.score - remaining[i].score);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
          relaxedColour = conflict;
        }
      }
      if (bestIdx !== null) break;
    }

    if (bestIdx !== null) {
      const [p2] = remaining.splice(bestIdx, 1);
      if (relaxedColour) colourRelaxations += 1;
      pairings.push(assignColorsDutchImproved(p1, p2, 99));
    }
  }

  return { pairings, colourRelaxations };
}
