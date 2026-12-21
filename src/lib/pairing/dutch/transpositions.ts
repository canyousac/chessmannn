/**
 * Module 7a — Transposition and exchange generation (FIDE Articles 4.2-4.4).
 *
 * Mirrors the reference implementation exactly, including its performance
 * heuristics, so that generated candidate sequences match one-for-one.
 */

import { PyRandom } from "./py-random";
import { sameOrder, type EnginePlayer } from "./types";

/** Lexicographic comparison of numeric lists (Python list-compare semantics). */
export function compareLists(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

export function listsEqual(a: readonly number[], b: readonly number[]): boolean {
  return compareLists(a, b) === 0;
}

/** FIDE 4.2.2 sort key: BSNs of the first N1 positions. */
export function lexicographicKey(perm: EnginePlayer[], n1: number): number[] {
  const len = Math.min(n1, perm.length);
  return perm.slice(0, len).map((p) => p.bsn);
}

/** Stable sort helper (Array.prototype.sort is stable in modern engines). */
function stableSortByKey(items: EnginePlayer[][], n1: number): EnginePlayer[][] {
  return [...items].sort((a, b) => compareLists(lexicographicKey(a, n1), lexicographicKey(b, n1)));
}

function signature(list: EnginePlayer[]): string {
  return list.map((p) => p.id).join("|");
}

/** Python `itertools.permutations` ordering. */
function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  const out: T[][] = [];
  const used = new Array(items.length).fill(false);
  const current: T[] = [];
  const walk = () => {
    if (current.length === items.length) {
      out.push(current.slice());
      return;
    }
    for (let i = 0; i < items.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      current.push(items[i]);
      walk();
      current.pop();
      used[i] = false;
    }
  };
  walk();
  return out;
}

function completeFideTranspositions(s2: EnginePlayer[], n1: number): EnginePlayer[][] {
  const sorted = stableSortByKey(permutations(s2), n1);
  const seen = new Set<string>();
  const unique: EnginePlayer[][] = [];
  for (const perm of sorted) {
    const sig = lexicographicKey(perm, n1).join(",");
    if (!seen.has(sig)) {
      seen.add(sig);
      unique.push(perm);
    }
  }
  return unique;
}

function bsnBasedTranspositions(
  s2: EnginePlayer[],
  n1: number,
  maxNeeded: number,
): EnginePlayer[][] {
  const out: EnginePlayer[][] = [];
  const n = s2.length;
  const moves = Math.min(maxNeeded, n1 * 2, 10);
  for (let i = 0; i < Math.min(moves, n - 1); i++) {
    for (let j = i + 1; j < Math.min(i + 3, n); j++) {
      const trans = s2.slice();
      [trans[i], trans[j]] = [trans[j], trans[i]];
      out.push(trans);
      if (out.length >= maxNeeded) return out;
    }
  }
  return out;
}

function scoreBasedTranspositions(
  s2: EnginePlayer[],
  _n1: number,
  maxNeeded: number,
): EnginePlayer[][] {
  const out: EnginePlayer[][] = [];
  const scoreSorted = [...s2].sort(
    (a, b) => b.score - a.score || a.pairingNumber - b.pairingNumber,
  );
  if (!sameOrder(scoreSorted, s2)) out.push(scoreSorted);
  const scoreReverse = [...s2].sort(
    (a, b) => a.score - b.score || b.pairingNumber - a.pairingNumber,
  );
  if (!sameOrder(scoreReverse, s2) && !out.some((t) => sameOrder(t, scoreReverse))) {
    out.push(scoreReverse);
  }
  return out.slice(0, maxNeeded);
}

function patternBasedTranspositions(
  s2: EnginePlayer[],
  _n1: number,
  maxNeeded: number,
): EnginePlayer[][] {
  const out: EnginePlayer[][] = [];
  const n = s2.length;
  if (n <= 1) return out;

  out.push([...s2].reverse());

  if (n >= 4 && out.length < maxNeeded) {
    const mid = Math.floor(n / 2);
    const first = s2.slice(0, mid);
    const second = s2.slice(mid);
    const interleaved: EnginePlayer[] = [];
    for (let i = 0; i < Math.min(first.length, second.length); i++) {
      interleaved.push(first[i], second[i]);
    }
    if (first.length > second.length) interleaved.push(...first.slice(second.length));
    else if (second.length > first.length) interleaved.push(...second.slice(first.length));
    out.push(interleaved);
  }

  for (let shift = 1; shift < Math.min(4, n, maxNeeded - out.length + 1); shift++) {
    out.push([...s2.slice(shift), ...s2.slice(0, shift)]);
    if (out.length >= maxNeeded) break;
  }

  return out.slice(0, maxNeeded);
}

function randomSamplingTranspositions(
  s2: EnginePlayer[],
  _n1: number,
  maxNeeded: number,
): EnginePlayer[][] {
  const out: EnginePlayer[][] = [];
  const rng = new PyRandom(42 + s2.length);
  const iterations = Math.min(maxNeeded, 10);
  for (let k = 0; k < iterations; k++) {
    const trans = s2.slice();
    const swaps = rng.randInt(1, 3);
    for (let s = 0; s < swaps; s++) {
      const [i, j] = rng.sampleIndices(trans.length, 2);
      [trans[i], trans[j]] = [trans[j], trans[i]];
    }
    if (!sameOrder(trans, s2) && !out.some((t) => sameOrder(t, trans))) out.push(trans);
  }
  return out;
}

function intelligentTranspositions(
  s2: EnginePlayer[],
  n1: number,
  maxConfigs: number,
): EnginePlayer[][] {
  const transpositions: EnginePlayer[][] = [s2.slice()];
  const strategies = [
    bsnBasedTranspositions,
    scoreBasedTranspositions,
    patternBasedTranspositions,
    randomSamplingTranspositions,
  ];
  for (const strategy of strategies) {
    if (transpositions.length >= maxConfigs) break;
    const generated = strategy(s2, n1, maxConfigs - transpositions.length);
    for (const trans of generated) {
      if (!transpositions.some((t) => sameOrder(t, trans))) transpositions.push(trans);
    }
  }
  return stableSortByKey(transpositions, n1).slice(0, maxConfigs);
}

function limitedTranspositions(s2: EnginePlayer[]): EnginePlayer[][] {
  if (s2.length === 0) return [];
  const transpositions: EnginePlayer[][] = [s2.slice()];
  const n = s2.length;

  if (n > 1) transpositions.push([...s2].reverse());
  for (let shift = 1; shift < Math.min(6, n); shift++) {
    transpositions.push([...s2.slice(shift), ...s2.slice(0, shift)]);
  }
  for (let i = 0; i < Math.min(n - 1, 10); i += 2) {
    const swapped = s2.slice();
    [swapped[i], swapped[i + 1]] = [swapped[i + 1], swapped[i]];
    transpositions.push(swapped);
  }
  if (n >= 4) {
    const mid = Math.floor(n / 2);
    const first = s2.slice(0, mid);
    const second = s2.slice(mid);
    const interleaved: EnginePlayer[] = [];
    for (let i = 0; i < Math.min(first.length, second.length); i++) {
      interleaved.push(first[i], second[i]);
    }
    if (first.length > second.length) interleaved.push(...first.slice(second.length));
    else if (second.length > first.length) interleaved.push(...second.slice(first.length));
    transpositions.push(interleaved);
  }
  const scoreSorted = [...s2].sort(
    (a, b) => b.score - a.score || a.pairingNumber - b.pairingNumber,
  );
  if (!sameOrder(scoreSorted, s2)) transpositions.push(scoreSorted);
  const ratingSorted = [...s2].sort(
    (a, b) => b.rating - a.rating || a.pairingNumber - b.pairingNumber,
  );
  if (!sameOrder(ratingSorted, s2)) transpositions.push(ratingSorted);

  const seen = new Set<string>();
  const unique: EnginePlayer[][] = [];
  for (const trans of transpositions) {
    const sig = signature(trans);
    if (!seen.has(sig)) {
      seen.add(sig);
      unique.push(trans);
    }
  }
  return unique.slice(0, 20);
}

/** FIDE Article 4.2 — S2 transposition sequence. */
export function generateS2Transpositions(s2: EnginePlayer[], n1: number): EnginePlayer[][] {
  if (s2.length === 0) return [];
  s2.forEach((p, i) => {
    if (p.bsn == null) p.bsn = i + 1;
  });
  if (s2.length <= 6) return completeFideTranspositions(s2, n1);
  if (s2.length <= 12) return intelligentTranspositions(s2, n1, 50);
  return limitedTranspositions(s2);
}

/** FIDE Article 4.3 — resident exchanges between S1 and S2. */
export function generateResidentExchanges(
  s1: EnginePlayer[],
  s2: EnginePlayer[],
): Array<[EnginePlayer[], EnginePlayer[]]> {
  if (s1.length === 0 || s2.length === 0) return [];

  const byArticle12 = (a: EnginePlayer, b: EnginePlayer) =>
    b.score - a.score || a.pairingNumber - b.pairingNumber;

  type Entry = {
    key: [number, number, number, number];
    s1: EnginePlayer[];
    s2: EnginePlayer[];
  };
  const exchanges: Entry[] = [];

  const maxS1 = Math.min(s1.length, 8);
  const maxS2 = Math.min(s2.length, 8);
  for (let i = 0; i < maxS1; i++) {
    for (let j = 0; j < maxS2; j++) {
      const newS1 = s1.slice();
      const newS2 = s2.slice();
      const tmp = newS1[i];
      newS1[i] = newS2[j];
      newS2[j] = tmp;
      newS1.sort(byArticle12);
      newS2.sort(byArticle12);
      exchanges.push({
        key: [1, Math.abs(s2[j].bsn - s1[i].bsn), -s1[i].bsn, s2[j].bsn],
        s1: newS1,
        s2: newS2,
      });
    }
  }

  if (s1.length <= 4 && s2.length <= 4) {
    for (let i1 = 0; i1 < s1.length; i1++) {
      for (let i2 = i1 + 1; i2 < s1.length; i2++) {
        for (let j1 = 0; j1 < s2.length; j1++) {
          for (let j2 = j1 + 1; j2 < s2.length; j2++) {
            const newS1 = s1.slice();
            const newS2 = s2.slice();
            let tmp = newS1[i1];
            newS1[i1] = newS2[j1];
            newS2[j1] = tmp;
            tmp = newS1[i2];
            newS1[i2] = newS2[j2];
            newS2[j2] = tmp;
            newS1.sort(byArticle12);
            newS2.sort(byArticle12);
            exchanges.push({
              key: [
                2,
                Math.abs(s2[j1].bsn + s2[j2].bsn - (s1[i1].bsn + s1[i2].bsn)),
                -Math.max(s1[i1].bsn, s1[i2].bsn),
                Math.min(s2[j1].bsn, s2[j2].bsn),
              ],
              s1: newS1,
              s2: newS2,
            });
          }
        }
      }
    }
  }

  exchanges.sort((a, b) => compareLists(a.key, b.key));
  return exchanges.slice(0, 50).map((e) => [e.s1, e.s2] as [EnginePlayer[], EnginePlayer[]]);
}

/** FIDE Article 4.4 — MDP exchanges between S1 and Limbo. */
export function generateMdpExchanges(
  s1: EnginePlayer[],
  limbo: EnginePlayer[],
): Array<[EnginePlayer[], EnginePlayer[]]> {
  const entries: Array<{ key: number[]; s1: EnginePlayer[]; limbo: EnginePlayer[] }> = [];
  for (let i = 0; i < s1.length; i++) {
    for (let j = 0; j < limbo.length; j++) {
      const newS1 = s1.slice();
      const newLimbo = limbo.slice();
      const tmp = newS1[i];
      newS1[i] = newLimbo[j];
      newLimbo[j] = tmp;
      newS1.sort((a, b) => b.score - a.score || a.pairingNumber - b.pairingNumber);
      entries.push({ key: [limbo[j].bsn], s1: newS1, limbo: newLimbo });
    }
  }
  entries.sort((a, b) => a.key.length - b.key.length || compareLists(a.key, b.key));
  return entries.map((e) => [e.s1, e.limbo] as [EnginePlayer[], EnginePlayer[]]);
}
