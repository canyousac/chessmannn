// Tappable suggestion chips for improvement-type written answers. Shown on the
// participant form below long-text questions that ask what could be better, so
// a player can tap a real-world chess-event challenge instead of typing from
// scratch. Each participant sees up to 3 chips drawn at random from the pool,
// so two participants rarely see the same set; tapping appends to the answer
// and swaps that chip for a fresh one the participant has not seen yet.

import type { FeedbackField } from "./fields";

export const SUGGESTION_CHIP_COUNT = 3;

export const IMPROVEMENT_SUGGESTIONS: readonly string[] = [
  "Pairings took too long between rounds",
  "Rounds started late",
  "Hard to find my board or pairing",
  "The playing hall was too noisy",
  "Not enough sets, clocks or scoresheets",
  "Better announcements for round times and breaks",
  "Food, water and seating between rounds",
  "Clearer prize and tiebreak information",
  "Long wait for the results and standings",
  "The venue was too hot or too cold",
  "Not enough toilets or drinking water",
  "Registration and check-in queue was slow",
  "Boards and tables felt cramped",
  "Lighting over the boards was poor",
  "Parents and spectators had nowhere to wait",
  "Clock rules were not explained clearly",
  "Appeals and arbiter decisions took too long",
  "Prize distribution ceremony ran too late",
  "No clear schedule for the next round",
  "Parking or directions to the venue were confusing",
  "Live games or results were not shared online",
  "Tiebreak rules were announced too late",
  "Not enough arbiters on the floor",
  "Time control changed without enough notice",
  "Photography and crowd noise disturbed games",
  "Name or rating was wrong on the pairing sheet",
  "No separate area for analysis after games",
  "Certificates or medals were not ready in time",
  "Entry fee receipts or invoices were missing",
  "Too few breaks between back-to-back rounds",
];

const IMPROVEMENT_KEYS = new Set(["improve", "anything_more", "biggest_problem"]);

/** Improvement-type long-text question: same matching as the widen migration. */
export function isImprovementField(field: FeedbackField): boolean {
  if (field.type !== "long_text") return false;
  return (
    IMPROVEMENT_KEYS.has(field.key) || /improve|anything more|biggest problem/i.test(field.label)
  );
}

/** Append a tapped suggestion to the current answer, one per line. */
export function appendSuggestion(current: string, suggestion: string): string {
  const trimmed = current.trimEnd();
  return trimmed ? `${trimmed}\n${suggestion}` : suggestion;
}

/**
 * Draw up to `count` suggestions not in `exclude`, in random order. Returns
 * fewer when the remaining pool is smaller than `count`.
 */
export function drawSuggestions(
  exclude: ReadonlySet<string>,
  count: number,
  random: () => number = Math.random,
  source: readonly string[] = IMPROVEMENT_SUGGESTIONS,
): string[] {
  const pool = source.filter((s) => !exclude.has(s));
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

/**
 * Chips after one is tapped: the tapped chip is swapped for a fresh suggestion
 * the participant has not been shown, or removed when the pool is exhausted.
 */
export function replaceSuggestion(
  shown: readonly string[],
  tapped: string,
  random: () => number = Math.random,
  source: readonly string[] = IMPROVEMENT_SUGGESTIONS,
): string[] {
  const next = drawSuggestions(new Set(shown), 1, random, source);
  if (next.length === 0) return shown.filter((s) => s !== tapped);
  return shown.map((s) => (s === tapped ? next[0] : s));
}
