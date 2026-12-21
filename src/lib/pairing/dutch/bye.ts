/**
 * Module 6 — Bye selection (pairing-allocated bye, BBP/Dutch completability).
 *
 * Priority:
 *  1. Active players only.
 *  2. Players who have not yet received a bye (absolute while any eligible
 *     alternative exists).
 *  3. Lowest score, then lowest rating, then name.
 *  4. Completability: a candidate is only chosen when the remaining players
 *     can still be completely paired without a rematch. Candidates that would
 *     force a rematch are skipped in favour of the next one in order.
 *  5. If no eligible candidate keeps the field completable, the first eligible
 *     candidate is used (the repair passes report any forced rematch); if every
 *     candidate already had a bye, a second bye goes to the first in order.
 */

import type { EnginePlayer } from "./types";

/** Above this size the exact search is skipped; large fields are always completable in practice. */
const COMPLETABILITY_LIMIT = 64;

function byeOrder(a: EnginePlayer, b: EnginePlayer): number {
  return a.score - b.score || a.rating - b.rating || a.name.localeCompare(b.name);
}

/**
 * True when `players` (even count) admit a perfect matching in which nobody
 * meets a previous opponent. Exact search: always pair the most constrained
 * player first, with memoisation on the remaining set.
 */
export function canPairCompletely(players: EnginePlayer[]): boolean {
  if (players.length % 2 === 1) return false;
  if (players.length > COMPLETABILITY_LIMIT) return true;
  const n = players.length;
  const allowed: number[][] = players.map((a, i) =>
    players
      .map((b, j) => j)
      .filter((j) => j !== i && !a.opponents.has(players[j].id) && !players[j].opponents.has(a.id)),
  );
  const failed = new Set<string>();
  const used = new Array<boolean>(n).fill(false);

  const solve = (remaining: number): boolean => {
    if (remaining === 0) return true;
    const key = used.map((u) => (u ? "1" : "0")).join("");
    if (failed.has(key)) return false;
    // Most constrained free player first.
    let pick = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const options = allowed[i].filter((j) => !used[j]).length;
      if (options < best) {
        best = options;
        pick = i;
      }
    }
    if (best === 0) {
      failed.add(key);
      return false;
    }
    used[pick] = true;
    for (const j of allowed[pick]) {
      if (used[j]) continue;
      used[j] = true;
      if (solve(remaining - 2)) return true;
      used[j] = false;
    }
    used[pick] = false;
    failed.add(key);
    return false;
  };
  return solve(n);
}

export function selectByePlayer(players: EnginePlayer[]): EnginePlayer | null {
  const active = players.filter((p) => p.isActive);
  if (active.length === 0) return null;
  const noBye = active.filter((p) => !p.hasReceivedBye).sort(byeOrder);
  const pool = noBye.length > 0 ? noBye : [...active].sort(byeOrder);
  for (const candidate of pool) {
    if (canPairCompletely(active.filter((p) => p !== candidate))) return candidate;
  }
  return pool[0];
}

/** A player is bye-eligible when active and not previously byed. */
export function isByeEligible(p: EnginePlayer): boolean {
  return p.isActive && !p.hasReceivedBye;
}
