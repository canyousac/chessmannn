import type { MatchSlot } from "./playoffs.types";

/**
 * Pure single-elimination bracket builder (Phase 14, ADR-0018).
 *
 * Deterministic: the same player count always produces the same bracket, and
 * the same seed always sits in the same slot. Nothing here touches Supabase,
 * React or the Swiss engine.
 */

export interface BracketMatchPlan {
  /** Stable key, `r<round>-m<board>`; the database assigns real uuids. */
  key: string;
  round_number: number;
  board_number: number;
  /** Seed numbers (1-based). `null` = slot decided by an earlier match. */
  white_seed: number | null;
  black_seed: number | null;
  next_key: string | null;
  next_slot: MatchSlot | null;
  /** Round-1 slot whose opponent seed does not exist: the seed walks through. */
  is_bye: boolean;
}

export interface BracketPlan {
  playerCount: number;
  bracketSize: number;
  numRounds: number;
  /** Round labels, index 0 = round 1. */
  roundLabels: string[];
  matches: BracketMatchPlan[];
}

export const MIN_PLAYOFF_PLAYERS = 2;
export const MAX_PLAYOFF_PLAYERS = 8;

/** Next power of two at or above `n`, clamped to the supported bracket sizes. */
export function bracketSizeFor(playerCount: number): number {
  if (playerCount <= 2) return 2;
  if (playerCount <= 4) return 4;
  return 8;
}

export function roundLabelsFor(numRounds: number): string[] {
  // Label from the final backwards: Final, Semifinal, Quarterfinal, …
  const fromFinal = ["Final", "Semifinal", "Quarterfinal", "Round of 16"];
  const labels: string[] = [];
  for (let r = 1; r <= numRounds; r++) {
    const back = numRounds - r;
    labels.push(fromFinal[back] ?? `Round ${r}`);
  }
  return labels;
}

/**
 * Standard bracket seed order. `order(2) = [1, 2]`, and each doubling
 * interleaves every seed with its complement, so the top seeds only meet in
 * the final: size 8 → [1, 8, 4, 5, 2, 7, 3, 6].
 */
export function seedOrder(bracketSize: number): number[] {
  let order = [1, 2];
  while (order.length < bracketSize) {
    const size = order.length * 2;
    const next: number[] = [];
    for (const seed of order) {
      next.push(seed, size + 1 - seed);
    }
    order = next;
  }
  return order;
}

function key(round: number, board: number): string {
  return `r${round}-m${board}`;
}

/**
 * Build the full bracket for `playerCount` seeded players.
 *
 * Missing seeds (player count below the bracket size) become byes: the present
 * seed is pre-placed into its round-2 slot, which is exactly how the top seeds
 * get a free pass in a 6-player bracket.
 */
export function buildBracket(playerCount: number): BracketPlan {
  if (!Number.isInteger(playerCount)) {
    throw new Error("Playoff player count must be a whole number");
  }
  if (playerCount < MIN_PLAYOFF_PLAYERS || playerCount > MAX_PLAYOFF_PLAYERS) {
    throw new Error(
      `Playoff supports ${MIN_PLAYOFF_PLAYERS}–${MAX_PLAYOFF_PLAYERS} players, got ${playerCount}`,
    );
  }

  const bracketSize = bracketSizeFor(playerCount);
  const numRounds = Math.log2(bracketSize);
  const order = seedOrder(bracketSize);
  const matches: BracketMatchPlan[] = [];

  // Round 1 from consecutive seed-order pairs; higher seed takes white.
  const firstRoundBoards = bracketSize / 2;
  for (let board = 1; board <= firstRoundBoards; board++) {
    const a = order[(board - 1) * 2];
    const b = order[(board - 1) * 2 + 1];
    const white = Math.min(a, b);
    const black = Math.max(a, b);
    const whiteExists = white <= playerCount;
    const blackExists = black <= playerCount;
    const hasNext = numRounds > 1;
    matches.push({
      key: key(1, board),
      round_number: 1,
      board_number: board,
      white_seed: whiteExists ? white : null,
      black_seed: blackExists ? black : null,
      next_key: hasNext ? key(2, Math.ceil(board / 2)) : null,
      next_slot: hasNext ? (board % 2 === 1 ? "white" : "black") : null,
      is_bye: whiteExists !== blackExists,
    });
  }

  // Later rounds: empty slots, wired to their parent.
  for (let round = 2; round <= numRounds; round++) {
    const boards = bracketSize / 2 ** round;
    for (let board = 1; board <= boards; board++) {
      const hasNext = round < numRounds;
      matches.push({
        key: key(round, board),
        round_number: round,
        board_number: board,
        white_seed: null,
        black_seed: null,
        next_key: hasNext ? key(round + 1, Math.ceil(board / 2)) : null,
        next_slot: hasNext ? (board % 2 === 1 ? "white" : "black") : null,
        is_bye: false,
      });
    }
  }

  // Walk byes through: a lone seed in round 1 is pre-placed in round 2.
  const byKey = new Map(matches.map((m) => [m.key, m]));
  for (const m of matches) {
    if (!m.is_bye || !m.next_key || !m.next_slot) continue;
    const seed = m.white_seed ?? m.black_seed;
    const parent = byKey.get(m.next_key);
    if (seed == null || !parent) continue;
    if (m.next_slot === "white") parent.white_seed = seed;
    else parent.black_seed = seed;
  }

  return {
    playerCount,
    bracketSize,
    numRounds,
    roundLabels: roundLabelsFor(numRounds),
    matches,
  };
}

/**
 * Players tied for first in the main tournament — the default playoff
 * selection. Pure: takes standings-shaped rows, returns candidates.
 */
export function tiedForFirst<T extends { player_id: string; score: number }>(
  rows: readonly T[],
): T[] {
  if (rows.length === 0) return [];
  const best = Math.max(...rows.map((r) => r.score));
  return rows.filter((r) => r.score === best);
}

/** True when a playoff can decide something the tiebreaks left open. */
export function playoffRecommended<T extends { player_id: string; score: number }>(
  rows: readonly T[],
): boolean {
  return tiedForFirst(rows).length > 1;
}
