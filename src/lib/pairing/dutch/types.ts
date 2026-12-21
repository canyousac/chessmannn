/**
 * Module 1 — Types.
 *
 * Internal working representation used by the Dutch Swiss engine. It is a
 * faithful stand-in for the reference implementation's mutable `Player`
 * object, holding only the fields the pairing algorithm reads or writes.
 */

import type { PairingCandidate } from "../types";

export const WHITE = "White" as const;
export const BLACK = "Black" as const;
export type Colour = typeof WHITE | typeof BLACK;

export interface EnginePlayer {
  id: string;
  name: string;
  rating: number;
  /** FIDE pairing number (Article 1.2 secondary sort key). */
  pairingNumber: number;
  score: number;
  /** Ids of opponents already faced. */
  opponents: Set<string>;
  /** Colours played, oldest first; byes are excluded. */
  colorHistory: Colour[];
  hasReceivedBye: boolean;
  isActive: boolean;
  /** Rounds in which this player floated down. */
  floatHistory: number[];
  /** True once the player has ever floated down (reference keeps this sticky). */
  isMovedDown: boolean;
  /** Bracket sequence number; reassigned per bracket. */
  bsn: number;
}

/** Deterministic key for the "have these two met?" lookup. */
export function matchKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Sets produced by `buildPreviousMatches`, i.e. sets whose contents are exactly
 * the union of the players' own `opponents` sets (Phase 16.2, ADR-0025).
 *
 * For such a set, `previous.has(matchKey(a.id, b.id))` is true **iff**
 * `a.opponents.has(b.id) || b.opponents.has(a.id)`: the key `a|b` can only ever
 * have been inserted while walking `a`'s or `b`'s opponent list. `havePlayed`
 * exploits that equivalence to answer from the two `Set<string>` membership
 * tests already on the players, avoiding the template-string allocation that CPU
 * profiling measured at ~13% of engine time (millions of probes per round from
 * the bracket search, the greedy fallback and the O(n^2) repair sweeps).
 *
 * Callers that hand-build a `previous` set (tests, `validation.ts`) are not
 * registered here and keep the original string-key behaviour, so the function is
 * a drop-in equivalence for every possible input.
 */
const opponentDerivedSets = new WeakSet<Set<string>>();

export function buildPreviousMatches(players: EnginePlayer[]): Set<string> {
  const set = new Set<string>();
  for (const p of players) {
    for (const o of p.opponents) set.add(matchKey(p.id, o));
  }
  opponentDerivedSets.add(set);
  return set;
}

export function havePlayed(previous: Set<string>, a: EnginePlayer, b: EnginePlayer): boolean {
  if (opponentDerivedSets.has(previous)) {
    return a.opponents.has(b.id) || b.opponents.has(a.id);
  }
  return previous.has(matchKey(a.id, b.id));
}

/** Convert the provider-level candidate DTO into a mutable engine player. */
export function toEnginePlayer(c: PairingCandidate, index: number): EnginePlayer {
  const floatHistory = [...(c.float_history ?? [])];
  return {
    id: c.player_id,
    name: c.name,
    rating: c.rating,
    pairingNumber: c.seed ?? index + 1,
    score: c.score,
    opponents: new Set(c.opponents),
    colorHistory: c.colors.map((x) => (x === "W" ? WHITE : BLACK)),
    hasReceivedBye: c.has_received_bye,
    isActive: c.is_active ?? true,
    floatHistory,
    isMovedDown: floatHistory.length > 0,
    bsn: index + 1,
  };
}

/** FIDE Article 1.2: score descending, then pairing number ascending. */
export function sortByScoreThenPairingNumber(players: EnginePlayer[]): EnginePlayer[] {
  return [...players].sort((a, b) => b.score - a.score || a.pairingNumber - b.pairingNumber);
}

/** Round-1 / pattern ordering: rating descending, then pairing number ascending. */
export function sortByRating(players: EnginePlayer[]): EnginePlayer[] {
  return [...players].sort((a, b) => b.rating - a.rating || a.pairingNumber - b.pairingNumber);
}

export function sameOrder(a: EnginePlayer[], b: EnginePlayer[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((p, i) => p === b[i]);
}
