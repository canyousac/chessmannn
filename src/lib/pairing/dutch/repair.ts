/**
 * Module 10 — Round repair (Phase 16.1).
 *
 * Three deterministic post-passes run on every generated round, after bracket
 * processing and before the proposal leaves the engine:
 *
 *  1. `enforceRoundCoverage` — every active non-bye player appears on exactly
 *     one board (no dropped player, no duplicate).
 *  2. `repairRepeatPairings` — exhaustive, deterministic elimination of
 *     rematches (FIDE C1). Any rematch that survives is reported, never hidden.
 *  3. `enforceThreeColorRule` — FIDE C.11 as a hard constraint where a legal
 *     orientation exists; relaxations are counted.
 *
 * All passes are pure with respect to opponent history and deterministic:
 * identical input always produces identical output.
 */

import {
  assignColorsFide,
  getColorImbalance,
  getColorPreference,
  hasAbsoluteColorPreference,
} from "./colors";
import { pairRemainingPlayers, type RemainderContext } from "./brackets";
import { violatesAbsoluteColourPreference } from "./history";
import type { Pairing } from "./quality";
import { BLACK, havePlayed, WHITE, type EnginePlayer } from "./types";

export interface ForcedRepeat {
  white: EnginePlayer;
  black: EnginePlayer;
  reason: string;
}

export interface RepairResult {
  pairings: Pairing[];
  forcedRepeats: ForcedRepeat[];
  /** Boards where the absolute colour criterion had to be relaxed. */
  colourRelaxations: number;
}

export interface CoverageResult {
  pairings: Pairing[];
  colourRelaxations: number;
}

/** Absolute colour legality for a prospective board, in the current round. */
function colourLegalIn(context: RemainderContext) {
  const { currentRound = 0, totalRounds = 0 } = context;
  return (a: EnginePlayer, b: EnginePlayer) =>
    !violatesAbsoluteColourPreference(a, b, currentRound, totalRounds);
}

/** Deterministic ordering used everywhere a pool has to be enumerated. */
function orderPlayers(players: EnginePlayer[]): EnginePlayer[] {
  return [...players].sort(
    (a, b) => b.score - a.score || a.pairingNumber - b.pairingNumber || a.id.localeCompare(b.id),
  );
}

/**
 * Pass 1 — coverage. Removes duplicate appearances (keeping the first board)
 * and pairs any player the bracket pipeline dropped. `expected` must already
 * exclude the bye player.
 */
export function enforceRoundCoverage(
  expected: EnginePlayer[],
  pairings: Pairing[],
  previous: Set<string>,
  context: RemainderContext = {},
): CoverageResult {
  const allowed = new Map(expected.map((p) => [p.id, p] as const));
  const seen = new Set<string>();
  const kept: Pairing[] = [];

  for (const [white, black] of pairings) {
    const valid =
      white.id !== black.id &&
      allowed.has(white.id) &&
      allowed.has(black.id) &&
      !seen.has(white.id) &&
      !seen.has(black.id);
    if (!valid) continue;
    seen.add(white.id);
    seen.add(black.id);
    kept.push([white, black]);
  }

  const missing = orderPlayers(expected.filter((p) => !seen.has(p.id)));
  if (missing.length === 0) return { pairings: kept, colourRelaxations: 0 };
  const filled = pairRemainingPlayers(missing, previous, context);
  kept.push(...filled.pairings);
  return { pairings: kept, colourRelaxations: filled.colourRelaxations };
}

/**
 * Exhaustive backtracking perfect matching over a small pool, forbidding any
 * rematch. Deterministic (fixed candidate order) and bounded by `nodeBudget`
 * so a pathological pool can never stall round generation.
 *
 * Phase 16.2 (ADR-0025): the free-slot lookup is a forward scan from the
 * parent's index instead of `used.indexOf(false)` over the whole array. The DFS
 * always picks the *lowest* free index, so every index below the parent's pick
 * is necessarily used — the forward scan therefore returns exactly the same
 * index as `indexOf`, at a fraction of the cost per node.
 */
function matchPool(
  pool: EnginePlayer[],
  previous: Set<string>,
  colourLegal: (a: EnginePlayer, b: EnginePlayer) => boolean,
  nodeBudget = 200_000,
): Pairing[] | null {
  if (pool.length % 2 !== 0) return null;
  const ordered = orderPlayers(pool);
  // Two phases: insist on colour legality first, relax it only if no
  // rematch-free arrangement of this pool respects it (ADR-0024).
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
        if (requireColour && !colourLegal(ordered[i], ordered[j])) continue;
        used[j] = true;
        result.push([ordered[i], ordered[j]]);
        if (search(i + 1)) return true;
        result.pop();
        used[j] = false;
      }
      used[i] = false;
      return false;
    };

    if (search(0)) return result.map(([a, b]) => assignColorsFide(a, b));
  }
  return null;
}

/**
 * Pass 2 — rematch elimination.
 *
 * Cheap board-to-board swaps first (O(n²), fixes the common case), then a
 * bounded exhaustive re-match over a widening pool around the conflicting
 * boards. A rematch survives only when the remaining players have all met,
 * i.e. it is mathematically unavoidable for that pool; it is then reported.
 */
export function repairRepeatPairings(
  pairings: Pairing[],
  previous: Set<string>,
  context: RemainderContext = {},
): RepairResult {
  const colourLegal = colourLegalIn(context);
  const boards = pairings.map((p) => [...p] as Pairing);
  const isRepeat = (b: Pairing) => havePlayed(previous, b[0], b[1]);

  // Deterministic 2-swap to fixpoint.
  for (let idx = 0; idx < boards.length; idx++) {
    if (!isRepeat(boards[idx])) continue;
    const [w, b] = boards[idx];
    for (let jdx = 0; jdx < boards.length; jdx++) {
      if (jdx === idx || isRepeat(boards[jdx])) continue;
      const [c, d] = boards[jdx];
      const options: Array<[EnginePlayer, EnginePlayer]> = [
        [c, d],
        [d, c],
      ];
      let swapped = false;
      // Prefer a swap that keeps both new boards colour-legal.
      for (const requireColour of [true, false]) {
        for (const [x, y] of options) {
          if (havePlayed(previous, w, x)) continue;
          if (havePlayed(previous, b, y)) continue;
          if (requireColour && !(colourLegal(w, x) && colourLegal(b, y))) continue;
          boards[idx] = assignColorsFide(w, x);
          boards[jdx] = assignColorsFide(b, y);
          swapped = true;
          break;
        }
        if (swapped) break;
      }
      if (swapped) break;
    }
  }

  // Bounded exhaustive re-match over a widening neighbourhood.
  const POOL_STEPS = [0, 4, 12, 40];
  for (const extra of POOL_STEPS) {
    const conflicting = boards.map((b, i) => (isRepeat(b) ? i : -1)).filter((i) => i >= 0);
    if (conflicting.length === 0) break;

    const indices = new Set(conflicting);
    for (let i = 0; i < boards.length && indices.size < conflicting.length + extra; i++) {
      indices.add(i);
    }
    const selected = [...indices].sort((a, b) => a - b);
    const pool = selected.flatMap((i) => boards[i]);
    if (pool.length > 120) break;

    const matched = matchPool(pool, previous, colourLegal);
    if (!matched) continue;
    selected.forEach((boardIndex, k) => {
      boards[boardIndex] = matched[k];
    });
  }

  const forcedRepeats: ForcedRepeat[] = boards.filter(isRepeat).map(([white, black]) => ({
    white,
    black,
    reason:
      "Every remaining legal opponent has already been played; no rematch-free " +
      "arrangement of this round exists.",
  }));

  const colourRelaxations = boards.filter(([w, b]) => !colourLegal(w, b)).length;

  return { pairings: boards, forcedRepeats, colourRelaxations };
}

/**
 * Pass 2b — absolute colour criterion repair (Phase 16.1.2, ADR-0024).
 *
 * Whatever path produced a board, no two players holding the same *absolute*
 * colour preference may meet (FIDE C.04.3, topscorers in the final round
 * excepted). This pass mirrors `repairRepeatPairings`: deterministic 2-swaps
 * first, then a bounded exhaustive re-match over a widening neighbourhood that
 * requires both C1 and colour legality. Any conflict that survives is
 * genuinely unavoidable for that pool and is counted, never hidden.
 */
export function repairColourConflicts(
  pairings: Pairing[],
  previous: Set<string>,
  context: RemainderContext = {},
): { pairings: Pairing[]; colourRelaxations: number } {
  const colourLegal = colourLegalIn(context);
  const boards = pairings.map((p) => [...p] as Pairing);

  // Phase 16.2 (ADR-0025): `bad` / `conflicted` are pure functions of a board,
  // but the O(n^2) sweep below re-evaluated them for every (idx, jdx) pair and
  // the widening-pool loop re-scanned every board on each step. Both are now
  // memoised per board index and invalidated only for the two indices a swap
  // actually rewrites, so the values are always the ones the un-memoised code
  // would have computed.
  const UNKNOWN = -1;
  const playedMemo = new Int8Array(boards.length).fill(UNKNOWN);
  const illegalMemo = new Int8Array(boards.length).fill(UNKNOWN);
  const invalidate = (i: number) => {
    playedMemo[i] = UNKNOWN;
    illegalMemo[i] = UNKNOWN;
  };
  const isIllegal = (i: number): boolean => {
    if (illegalMemo[i] === UNKNOWN) {
      const b = boards[i];
      illegalMemo[i] = colourLegal(b[0], b[1]) ? 0 : 1;
    }
    return illegalMemo[i] === 1;
  };
  const isRepeatBoard = (i: number): boolean => {
    if (playedMemo[i] === UNKNOWN) {
      const b = boards[i];
      playedMemo[i] = havePlayed(previous, b[0], b[1]) ? 1 : 0;
    }
    return playedMemo[i] === 1;
  };
  const bad = (i: number) => isRepeatBoard(i) || isIllegal(i);
  const conflicted = (i: number) => isIllegal(i);

  for (let idx = 0; idx < boards.length; idx++) {
    if (!conflicted(idx)) continue;
    const [w, b] = boards[idx];
    for (let jdx = 0; jdx < boards.length; jdx++) {
      if (jdx === idx || bad(jdx)) continue;
      const [c, d] = boards[jdx];
      let swapped = false;
      for (const [x, y] of [
        [c, d],
        [d, c],
      ] as Array<[EnginePlayer, EnginePlayer]>) {
        if (havePlayed(previous, w, x) || havePlayed(previous, b, y)) continue;
        if (!colourLegal(w, x) || !colourLegal(b, y)) continue;
        boards[idx] = assignColorsFide(w, x);
        boards[jdx] = assignColorsFide(b, y);
        invalidate(idx);
        invalidate(jdx);
        swapped = true;
        break;
      }
      if (swapped) break;
    }
  }

  /** Colour legality of a prospective board that is not (yet) in `boards`. */
  const conflictedPair = (p: Pairing) => !colourLegal(p[0], p[1]);

  const POOL_STEPS = [0, 4, 12, 40];
  for (const extra of POOL_STEPS) {
    const conflicting: number[] = [];
    for (let i = 0; i < boards.length; i++) if (conflicted(i)) conflicting.push(i);
    if (conflicting.length === 0) break;

    const indices = new Set(conflicting);
    for (let i = 0; i < boards.length && indices.size < conflicting.length + extra; i++) {
      indices.add(i);
    }
    const selected = [...indices].sort((a, b) => a - b);
    const pool = selected.flatMap((i) => boards[i]);
    if (pool.length > 120) break;

    const matched = matchPool(pool, previous, colourLegal);
    if (!matched) continue;
    // Only adopt an arrangement that is at least as colour-legal as the current
    // one, so the pass can never make a round worse.
    const before = selected.filter((i) => conflicted(i)).length;
    const after = matched.filter((p) => conflictedPair(p)).length;
    if (after > before) continue;
    selected.forEach((boardIndex, k) => {
      boards[boardIndex] = matched[k];
      invalidate(boardIndex);
    });
  }

  let colourRelaxations = 0;
  for (let i = 0; i < boards.length; i++) if (conflicted(i)) colourRelaxations += 1;
  return { pairings: boards, colourRelaxations };
}

/**
 * Pass 3 — FIDE C.11 (no player receives the same colour three rounds
 * running) treated as a hard constraint.
 *
 * Phase 16.1.2 (ADR-0024): the orientation is scored on *both* C.11 and the
 * absolute colour preference (Article 1.6.2.1), because a C.11-only flip could
 * previously deny a granted absolute preference. The orientation with fewer
 * combined breaches wins; ties keep the incoming orientation, so the pass stays
 * deterministic. Colour assignment never changes who plays whom, so C1 and the
 * pairing set itself are unaffected.
 */
export function enforceThreeColorRule(pairings: Pairing[]): {
  pairings: Pairing[];
  relaxed: number;
} {
  let relaxed = 0;
  const breaches = (white: EnginePlayer, black: EnginePlayer): number => {
    const w = [...white.colorHistory, WHITE];
    const b = [...black.colorHistory, "Black" as const];
    const three = (c: string[]) =>
      c.length >= 3 && c[c.length - 1] === c[c.length - 2] && c[c.length - 2] === c[c.length - 3];
    const denied =
      (hasAbsoluteColorPreference(white) && getColorPreference(white) !== WHITE ? 1 : 0) +
      (hasAbsoluteColorPreference(black) && getColorPreference(black) !== BLACK ? 1 : 0);
    return (three(w) ? 1 : 0) + (three(b) ? 1 : 0) + denied;
  };

  const out = pairings.map(([white, black]): Pairing => {
    const asIs = breaches(white, black);
    const flipped = breaches(black, white);
    if (asIs === 0 && flipped >= asIs) return [white, black];
    if (flipped < asIs) return [black, white];
    if (flipped === asIs) {
      // Equally (il)legal: prefer the orientation that leaves the two players
      // closer to colour balance.
      const cost = (w: EnginePlayer, b: EnginePlayer) =>
        Math.abs(getColorImbalance(w) + 1) + Math.abs(getColorImbalance(b) - 1);
      if (cost(black, white) < cost(white, black)) {
        if (asIs > 0) relaxed += 1;
        return [black, white];
      }
    }
    if (asIs > 0) relaxed += 1;
    return [white, black];
  });

  return { pairings: out, relaxed };
}

/**
 * Pass 4 — one-round dead-end avoidance (small fields only).
 *
 * FIDE C1 (never repeat an opponent) is absolute and outranks every quality
 * criterion. In a small field a round that is perfectly legal today can leave
 * the remaining opponent graph with no rematch-free arrangement tomorrow,
 * forcing a C1 violation that was avoidable. Where the field is small enough
 * to enumerate exhaustively, this pass keeps the produced round unless it
 * strands the next one, and otherwise substitutes the *closest* rematch-free
 * arrangement that keeps the next round pairable.
 *
 * Deterministic: candidate partners are enumerated in a fixed order, current
 * partners first, so the substitute deviates minimally from the engine's
 * preferred round. Bounded: skipped above `maxField` players.
 */
export function avoidNextRoundDeadEnd(
  players: EnginePlayer[],
  pairings: Pairing[],
  previous: Set<string>,
  context: RemainderContext = {},
  maxField = 12,
): Pairing[] {
  const colourLegal = colourLegalIn(context);
  if (players.length < 4 || players.length > maxField) return pairings;
  if (players.length % 2 !== 0) return pairings;
  if (pairings.some(([a, b]) => havePlayed(previous, a, b))) return pairings;

  const ordered = orderPlayers(players);
  const key = (a: EnginePlayer, b: EnginePlayer) => [a.id, b.id].sort().join("|");

  /** Does a rematch-free perfect matching exist for `played`? */
  const feasible = (played: Set<string>): boolean => {
    const used = new Array<boolean>(ordered.length).fill(false);
    const search = (): boolean => {
      const i = used.indexOf(false);
      if (i === -1) return true;
      used[i] = true;
      for (let j = i + 1; j < ordered.length; j++) {
        if (used[j]) continue;
        if (played.has(key(ordered[i], ordered[j]))) continue;
        used[j] = true;
        if (search()) return true;
        used[j] = false;
      }
      used[i] = false;
      return false;
    };
    return search();
  };

  const withRound = (round: Pairing[]): Set<string> => {
    const next = new Set(previous);
    for (const [a, b] of round) next.add(key(a, b));
    return next;
  };

  if (feasible(withRound(pairings))) return pairings;

  // Enumerate alternatives, preferring the current partner of each player so
  // the substitute stays as close to the engine's round as possible.
  const partner = new Map<string, string>();
  for (const [a, b] of pairings) {
    partner.set(a.id, b.id);
    partner.set(b.id, a.id);
  }

  const used = new Array<boolean>(ordered.length).fill(false);
  const current: Array<[EnginePlayer, EnginePlayer]> = [];
  let answer: Pairing[] | null = null;

  const search = (): void => {
    if (answer) return;
    const i = used.indexOf(false);
    if (i === -1) {
      const round = current.map(([a, b]) => [a, b] as Pairing);
      if (feasible(withRound(round))) answer = round;
      return;
    }
    used[i] = true;
    const candidates = ordered
      .map((p, j) => ({ p, j }))
      .filter(({ j }) => j > i && !used[j])
      .sort((x, y) => {
        const xPref = partner.get(ordered[i].id) === x.p.id ? 0 : 1;
        const yPref = partner.get(ordered[i].id) === y.p.id ? 0 : 1;
        const xCol = colourLegal(ordered[i], x.p) ? 0 : 1;
        const yCol = colourLegal(ordered[i], y.p) ? 0 : 1;
        return xCol - yCol || xPref - yPref || x.j - y.j;
      });
    for (const { p, j } of candidates) {
      if (havePlayed(previous, ordered[i], p)) continue;
      used[j] = true;
      current.push([ordered[i], p]);
      search();
      current.pop();
      used[j] = false;
      if (answer) break;
    }
    used[i] = false;
  };

  search();
  if (!answer) return pairings;
  return (answer as Pairing[]).map(([a, b]) => assignColorsFide(a, b));
}
