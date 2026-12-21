import { selectBergerTable } from "./berger";

export interface ScheduledGame {
  /** Index into the ordered list. */
  white: number;
  black: number;
}

export interface ScheduledRound {
  games: ScheduledGame[];
  /** Index of the player sitting out, or null when the field is even. */
  byeIndex: number | null;
}

/** Number of rounds in one full cycle for `playerCount` players. */
export function roundRobinCycleLength(playerCount: number): number {
  return selectBergerTable(playerCount).table.length;
}

/**
 * Berger-table schedule for a single round (1-indexed).
 *
 * Rounds beyond one full cycle repeat the cycle with the colours reversed,
 * which is the standard double round-robin convention.
 */
export function roundRobinRound(playerCount: number, roundNumber: number): ScheduledRound {
  const { table, byeSlot } = selectBergerTable(playerCount);
  if (roundNumber < 1) throw new Error(`Round ${roundNumber} is not a valid round number.`);

  const cycle = Math.floor((roundNumber - 1) / table.length);
  const schedule = table[(roundNumber - 1) % table.length];
  const reverseColours = cycle % 2 === 1;

  const games: ScheduledGame[] = [];
  let byeIndex: number | null = null;

  for (const [a, b] of schedule) {
    if (byeSlot !== null && (a === byeSlot || b === byeSlot)) {
      const real = a === byeSlot ? b : a;
      if (real < playerCount) byeIndex = real;
      continue;
    }
    if (a >= playerCount || b >= playerCount) continue;
    games.push(reverseColours ? { white: b, black: a } : { white: a, black: b });
  }

  return { games, byeIndex };
}
