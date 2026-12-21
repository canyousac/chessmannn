/**
 * Module 4 — Colour balance (FIDE Article 1.6.2 and Article 5).
 *
 * Performance note (Phase 16.2, ADR-0025): the four per-player colour facts
 * below (imbalance, absolute preference, strong preference, preference,
 * three-in-a-row) are pure functions of `EnginePlayer.colorHistory`, which the
 * engine never mutates during a round — `toEnginePlayer` builds it once per
 * generation and every consumer only reads it. They were, however, recomputed
 * from scratch on every legality probe (two `Array.filter` allocations per
 * `getColorImbalance` call, and `hasAbsoluteColorPreference` /
 * `getColorPreference` each called it again), which CPU profiling identified as
 * ~26% of engine time at 1000 players. The facts are therefore computed once
 * per player in a single pass and memoised in a `WeakMap`. The cache is keyed on
 * the player object and additionally validated against the identity and length
 * of `colorHistory`, so any caller that replaces or appends to the array
 * transparently gets a fresh computation. Returned values are bit-identical to
 * the previous implementations, so pairing output is unchanged.
 */

import { BLACK, WHITE, type Colour, type EnginePlayer } from "./types";

function played(p: EnginePlayer): Colour[] {
  return p.colorHistory;
}

interface ColourFacts {
  /** The exact array the facts were derived from (cache validity guard). */
  history: Colour[];
  length: number;
  imbalance: number;
  absolute: boolean;
  strong: boolean;
  preference: Colour | null;
  threeConsecutive: boolean;
}

const factsCache = new WeakMap<EnginePlayer, ColourFacts>();

function computeFacts(c: Colour[]): Omit<ColourFacts, "history" | "length"> {
  let whites = 0;
  for (let i = 0; i < c.length; i++) if (c[i] === WHITE) whites += 1;
  const imbalance = whites - (c.length - whites);

  // Article 1.6.2.1 — absolute preference.
  const repeatedLast = c.length >= 2 && c[c.length - 1] === c[c.length - 2];
  const absolute = c.length >= 1 && (Math.abs(imbalance) > 1 || repeatedLast);

  // Article 1.6.2.2 — strong (non-absolute) preference.
  const strong = !absolute && c.length >= 1 && Math.abs(imbalance) === 1;

  // Article 1.6.2 — absolute, strong or mild preference (null when none).
  let preference: Colour | null;
  if (c.length === 0) preference = null;
  else if (Math.abs(imbalance) > 1) preference = imbalance > 1 ? BLACK : WHITE;
  else if (repeatedLast) preference = c[c.length - 1] === WHITE ? BLACK : WHITE;
  else if (imbalance === 1) preference = BLACK;
  else if (imbalance === -1) preference = WHITE;
  else preference = c[c.length - 1] === WHITE ? BLACK : WHITE;

  // C11 — same colour three rounds running.
  const threeConsecutive =
    c.length >= 3 && c[c.length - 1] === c[c.length - 2] && c[c.length - 2] === c[c.length - 3];

  return { imbalance, absolute, strong, preference, threeConsecutive };
}

function facts(p: EnginePlayer): ColourFacts {
  const c = played(p);
  const cached = factsCache.get(p);
  if (cached && cached.history === c && cached.length === c.length) return cached;
  const fresh: ColourFacts = { history: c, length: c.length, ...computeFacts(c) };
  factsCache.set(p, fresh);
  return fresh;
}

export function getColorImbalance(p: EnginePlayer): number {
  return facts(p).imbalance;
}

/** Article 1.6.2.1 — absolute preference. */
export function hasAbsoluteColorPreference(p: EnginePlayer): boolean {
  return facts(p).absolute;
}

/** Article 1.6.2.2 — strong (non-absolute) preference. */
export function hasStrongColorPreference(p: EnginePlayer): boolean {
  return facts(p).strong;
}

/** Article 1.6.2 — absolute, strong or mild preference (null when none). */
export function getColorPreference(p: EnginePlayer): Colour | null {
  return facts(p).preference;
}

/** C11 — same colour three rounds running. */
export function hasThreeConsecutiveColors(p: EnginePlayer): boolean {
  return facts(p).threeConsecutive;
}

export function colorsSatisfyPreferences(
  white: EnginePlayer,
  black: EnginePlayer,
  useFideRules = true,
): boolean {
  const wp = getColorPreference(white);
  const bp = getColorPreference(black);
  if (useFideRules) {
    return (!wp || wp === WHITE) && (!bp || bp === BLACK);
  }
  if (hasAbsoluteColorPreference(white) && wp !== WHITE) return false;
  if (hasAbsoluteColorPreference(black) && bp !== BLACK) return false;
  return true;
}

export function colorsSatisfyFidePreferences(w: EnginePlayer, b: EnginePlayer): boolean {
  return colorsSatisfyPreferences(w, b, true);
}

/** Article 5.2.3 — most recent round where the two players had opposite colours. */
export function findMostRecentAlternatingColors(p1: EnginePlayer, p2: EnginePlayer): number | null {
  const a = played(p1);
  const b = played(p2);
  for (let i = Math.min(a.length, b.length) - 1; i >= 0; i--) {
    if (a[i] !== b[i]) return i;
  }
  return null;
}

type Pair = [EnginePlayer, EnginePlayer];

/** FIDE Article 5.2 colour allocation. Returns [white, black]. */
export function assignColorsFide(p1: EnginePlayer, p2: EnginePlayer): Pair {
  const pref1 = getColorPreference(p1);
  const pref2 = getColorPreference(p2);
  const abs1 = hasAbsoluteColorPreference(p1);
  const abs2 = hasAbsoluteColorPreference(p2);
  const strong1 = hasStrongColorPreference(p1);
  const strong2 = hasStrongColorPreference(p2);

  // 5.2.1 grant both preferences
  if (pref1 && pref2 && pref1 !== pref2) {
    return pref1 === WHITE ? [p1, p2] : [p2, p1];
  }

  // 5.2.2 grant the stronger preference
  if (abs1 && abs2) {
    const b1 = Math.abs(getColorImbalance(p1));
    const b2 = Math.abs(getColorImbalance(p2));
    if (b1 > b2) return pref1 === WHITE ? [p1, p2] : [p2, p1];
    if (b2 > b1) return pref2 === WHITE ? [p2, p1] : [p1, p2];
    // equal absolute conflict — fall through
  } else if (abs1 && !abs2) {
    return pref1 === WHITE ? [p1, p2] : [p2, p1];
  } else if (abs2 && !abs1) {
    return pref2 === WHITE ? [p2, p1] : [p1, p2];
  } else if (strong1 && strong2) {
    if (pref1 && pref2 && pref1 !== pref2) {
      return pref1 === WHITE ? [p1, p2] : [p2, p1];
    }
    // same strong preference — fall through
  } else if (strong1 && !strong2 && !abs2) {
    return pref1 === WHITE ? [p1, p2] : [p2, p1];
  } else if (strong2 && !strong1 && !abs1) {
    return pref2 === WHITE ? [p2, p1] : [p1, p2];
  }

  // 5.2.3 alternate from the most recent differing round
  const recent = findMostRecentAlternatingColors(p1, p2);
  if (recent !== null) {
    const c1 = played(p1);
    const c2 = played(p2);
    if (recent < c1.length && recent < c2.length) {
      return c1[recent] === WHITE ? [p2, p1] : [p1, p2];
    }
  }

  // 5.2.4 preference of the higher-ranked player
  const p1Higher =
    -p1.score < -p2.score ||
    (p1.score === p2.score &&
      (-p1.rating < -p2.rating ||
        (p1.rating === p2.rating && p1.pairingNumber < p2.pairingNumber)));
  const higher = p1Higher ? p1 : p2;
  const lower = p1Higher ? p2 : p1;
  const higherPref = getColorPreference(higher);
  if (higherPref) return higherPref === WHITE ? [higher, lower] : [lower, higher];

  // 5.2.5 pairing-number parity
  return higher.pairingNumber % 2 === 1 ? [higher, lower] : [lower, higher];
}

/** Balance-driven allocation used by the Dutch fallback paths. */
export function assignByColorBalance(
  p1: EnginePlayer,
  p2: EnginePlayer,
  currentRound: number,
): Pair {
  const c1 = played(p1);
  const c2 = played(p2);
  const b1 = getColorImbalance(p1);
  const b2 = getColorImbalance(p2);
  if (b1 < b2) return [p1, p2];
  if (b2 < b1) return [p2, p1];

  const last1 = c1.length ? c1[c1.length - 1] : null;
  const last2 = c2.length ? c2[c2.length - 1] : null;
  if (last1 === BLACK && last2 !== BLACK) return [p1, p2];
  if (last2 === BLACK && last1 !== BLACK) return [p2, p1];
  if (last1 === WHITE && last2 !== WHITE) return [p2, p1];
  if (last2 === WHITE && last1 !== WHITE) return [p1, p2];

  if (p1.rating >= p2.rating) {
    return (currentRound + p1.pairingNumber) % 2 === 0 ? [p1, p2] : [p2, p1];
  }
  return (currentRound + p2.pairingNumber) % 2 === 0 ? [p2, p1] : [p1, p2];
}

/** Dutch-system allocation used by greedy/remainder pairing. */
export function assignColorsDutchImproved(
  p1: EnginePlayer,
  p2: EnginePlayer,
  currentRound: number,
): Pair {
  const pref1 = getColorPreference(p1);
  const pref2 = getColorPreference(p2);
  const abs1 = hasAbsoluteColorPreference(p1);
  const abs2 = hasAbsoluteColorPreference(p2);

  if (abs1 && !abs2) return pref1 === WHITE ? [p1, p2] : [p2, p1];
  if (abs2 && !abs1) return pref2 === WHITE ? [p2, p1] : [p1, p2];
  if (abs1 && abs2) {
    if (pref1 === WHITE && pref2 === BLACK) return [p1, p2];
    if (pref1 === BLACK && pref2 === WHITE) return [p2, p1];
    return assignByColorBalance(p1, p2, currentRound);
  }

  if (pref1 && pref2) {
    if (pref1 === WHITE && pref2 === BLACK) return [p1, p2];
    if (pref1 === BLACK && pref2 === WHITE) return [p2, p1];
    if (pref1 === pref2) return assignByColorBalance(p1, p2, currentRound);
  }

  if (pref1 && !pref2) return pref1 === WHITE ? [p1, p2] : [p2, p1];
  if (pref2 && !pref1) return pref2 === WHITE ? [p2, p1] : [p1, p2];

  return assignByColorBalance(p1, p2, currentRound);
}
