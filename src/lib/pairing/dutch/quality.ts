/**
 * Module 8a — FIDE quality criteria [C6-C21] configuration scoring/selection.
 */

import {
  colorsSatisfyFidePreferences,
  getColorPreference,
  hasAbsoluteColorPreference,
  hasStrongColorPreference,
  hasThreeConsecutiveColors,
} from "./colors";
import { compareLists, listsEqual } from "./transpositions";
import { BLACK, WHITE, type EnginePlayer } from "./types";

export type Pairing = [EnginePlayer, EnginePlayer];

export interface BracketConfiguration {
  name: string;
  pairings: Pairing[];
  unpaired: EnginePlayer[];
  pairedCount: number;
  colorViolations: number;
  scoreDiffTotal?: number;
  // Quality metrics (filled in by computeQualityMetrics)
  downfloaters?: number;
  psd?: number[];
  byeViolation?: number;
  repeatPairingViolations?: number;
  threeConsecutiveColorViolations?: number;
  absoluteColorViolations?: number;
  strongColorViolations?: number;
  totalPreviousFloats?: number;
  floatCountsSorted?: number[];
  mildColorViolations?: number;
}

/** FIDE Article 1.8 — Pairing Score Difference list, highest first. */
export function computePsdList(
  pairings: Pairing[],
  downfloaters: EnginePlayer[],
  bracketScore: number,
): number[] {
  const psd = pairings.map(([a, b]) => Math.abs(a.score - b.score));
  const artificial = bracketScore - 1;
  for (const p of downfloaters) psd.push(p.score - artificial);
  return psd.sort((a, b) => b - a);
}

export function computeQualityMetrics(config: BracketConfiguration): void {
  const { pairings, unpaired } = config;
  config.downfloaters = unpaired.length;

  if (!config.psd || config.psd.length === 0) {
    let scores: number[] = [];
    if (pairings.length > 0) scores = pairings.flatMap(([a, b]) => [a.score, b.score]);
    const bracketScore = scores.length ? Math.min(...scores) : 0;
    config.psd = computePsdList(pairings, unpaired, bracketScore);
  }

  config.byeViolation = 0;
  config.repeatPairingViolations = 0;

  config.threeConsecutiveColorViolations = pairings.filter(
    ([a, b]) => hasThreeConsecutiveColors(a) || hasThreeConsecutiveColors(b),
  ).length;

  // Reference quirk: the expected colour is derived by comparing against the
  // white player of the first pairing. Reproduced verbatim for parity.
  const firstWhite = pairings.length ? pairings[0][0] : null;

  config.absoluteColorViolations = pairings.filter(([p1, p2]) => {
    const isFirst = p1 === firstWhite;
    const a =
      hasAbsoluteColorPreference(p1) && getColorPreference(p1) !== (isFirst ? WHITE : BLACK);
    const b =
      hasAbsoluteColorPreference(p2) && getColorPreference(p2) !== (isFirst ? BLACK : WHITE);
    return a || b;
  }).length;

  config.strongColorViolations = pairings.filter(([p1, p2]) => {
    const isFirst = p1 === firstWhite;
    const a =
      hasStrongColorPreference(p1) &&
      !hasAbsoluteColorPreference(p1) &&
      getColorPreference(p1) !== (isFirst ? WHITE : BLACK);
    const b =
      hasStrongColorPreference(p2) &&
      !hasAbsoluteColorPreference(p2) &&
      getColorPreference(p2) !== (isFirst ? BLACK : WHITE);
    return a || b;
  }).length;

  const floatCounts = unpaired.map((p) => p.floatHistory.length);
  config.totalPreviousFloats = floatCounts.reduce((a, b) => a + b, 0);
  config.floatCountsSorted = [...floatCounts].sort((a, b) => b - a);

  config.mildColorViolations = pairings.filter(
    ([p1, p2]) =>
      !colorsSatisfyFidePreferences(p1, p2) &&
      !hasAbsoluteColorPreference(p1) &&
      !hasAbsoluteColorPreference(p2) &&
      !hasStrongColorPreference(p1) &&
      !hasStrongColorPreference(p2),
  ).length;
}

type NumericKey = keyof Pick<
  BracketConfiguration,
  | "downfloaters"
  | "byeViolation"
  | "repeatPairingViolations"
  | "threeConsecutiveColorViolations"
  | "absoluteColorViolations"
  | "strongColorViolations"
  | "totalPreviousFloats"
  | "mildColorViolations"
>;

function narrowByMin(configs: BracketConfiguration[], key: NumericKey): BracketConfiguration[] {
  const min = Math.min(...configs.map((c) => c[key] ?? 0));
  return configs.filter((c) => (c[key] ?? 0) === min);
}

/** Apply criteria C6-C21 in strict descending priority. */
export function applyQualityCriteria(
  configurations: BracketConfiguration[],
): BracketConfiguration | null {
  if (configurations.length === 0) return null;
  let current = [...configurations];

  current = narrowByMin(current, "downfloaters");
  if (current.length === 1) return current[0];

  current = [...current].sort((a, b) => compareLists(a.psd ?? [], b.psd ?? []));
  const bestPsd = current[0].psd ?? [];
  current = current.filter((c) => listsEqual(c.psd ?? [], bestPsd));
  if (current.length === 1) return current[0];

  current = narrowByMin(current, "byeViolation");
  if (current.length === 1) return current[0];

  current = narrowByMin(current, "repeatPairingViolations");
  if (current.length === 1) return current[0];

  current = narrowByMin(current, "threeConsecutiveColorViolations");
  if (current.length === 1) return current[0];

  current = narrowByMin(current, "absoluteColorViolations");
  if (current.length === 1) return current[0];

  current = narrowByMin(current, "strongColorViolations");
  if (current.length === 1) return current[0];

  current = narrowByMin(current, "totalPreviousFloats");
  if (current.length === 1) return current[0];

  current = [...current].sort((a, b) =>
    compareLists(a.floatCountsSorted ?? [], b.floatCountsSorted ?? []),
  );
  const bestFloats = current[0].floatCountsSorted ?? [];
  current = current.filter((c) => listsEqual(c.floatCountsSorted ?? [], bestFloats));
  if (current.length === 1) return current[0];

  return narrowByMin(current, "mildColorViolations")[0];
}

export function selectBestConfiguration(
  configurations: BracketConfiguration[],
): BracketConfiguration | null {
  if (configurations.length === 0) return null;
  const valid = configurations.filter((c) => c.pairedCount > 0);
  if (valid.length === 0) return null;
  for (const config of valid) computeQualityMetrics(config);
  return applyQualityCriteria(valid);
}
