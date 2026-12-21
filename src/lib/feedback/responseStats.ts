// Pure aggregations behind the organizer responses dashboard (bento layout):
// rating score model, satisfaction split, per-day counts and theme grouping.
// Everything here derives from already-loaded responses; nothing refetches.

import type { FeedbackField } from "./fields";

export interface RatingSpec {
  fieldKey: string;
  scale: number;
  /** Emoji for a 1-based score, when the question is an emoji choice. */
  emojiFor: (score: number) => string | null;
}

/**
 * The primary rated question: an emoji single_choice or a native rating field,
 * whichever comes first. Everything scored in the dashboard pairs against it.
 */
export function ratingSpecOf(fields: readonly FeedbackField[]): RatingSpec | null {
  for (const field of fields) {
    if (field.type === "single_choice" && field.config.display === "emoji") {
      const options = field.config.options ?? [];
      if (options.length >= 2) {
        return {
          fieldKey: field.key,
          scale: options.length,
          emojiFor: (score) => options[score - 1] ?? null,
        };
      }
    }
    if (field.type === "rating") {
      const scale = field.config.scale ?? 5;
      return { fieldKey: field.key, scale, emojiFor: () => null };
    }
  }
  return null;
}

/** 1-based score a response gave on the rated question, if it answered it. */
export function ratingScoreOf(
  spec: RatingSpec,
  answers: readonly { field_key: string; value: unknown }[],
): number | null {
  const answer = answers.find((a) => a.field_key === spec.fieldKey);
  if (!answer) return null;
  if (typeof answer.value === "number") {
    return Number.isInteger(answer.value) && answer.value >= 1 && answer.value <= spec.scale
      ? answer.value
      : null;
  }
  if (typeof answer.value === "string") {
    // Emoji choice: the score is the option's position on the scale.
    for (let score = 1; score <= spec.scale; score += 1) {
      if (spec.emojiFor(score) === answer.value) return score;
    }
  }
  return null;
}

export interface SatisfactionSplit {
  negative: number;
  neutral: number;
  positive: number;
  total: number;
}

/** Bottom 40% of the scale is negative, top 30%+ positive, the rest neutral. */
export function satisfactionSplit(scores: readonly number[], scale: number): SatisfactionSplit {
  const split: SatisfactionSplit = { negative: 0, neutral: 0, positive: 0, total: scores.length };
  for (const score of scores) {
    const ratio = score / scale;
    if (ratio <= 0.4) split.negative += 1;
    else if (ratio >= 0.7) split.positive += 1;
    else split.neutral += 1;
  }
  return split;
}

/** Submission counts for the `days` calendar days ending today, oldest first. */
export function dailyCounts(submittedAts: readonly string[], days = 7, now = new Date()): number[] {
  const counts = Array.from({ length: days }, () => 0);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - (days - 1));
  for (const iso of submittedAts) {
    const time = new Date(iso).getTime();
    if (Number.isNaN(time)) continue;
    const index = Math.floor((time - start.getTime()) / 86_400_000);
    if (index >= 0 && index < days) counts[index] += 1;
  }
  return counts;
}

export interface TextAnswer {
  text: string;
  /** Rating the same respondent gave, when the form has a rated question. */
  score: number | null;
}

export interface Theme {
  label: string;
  answers: TextAnswer[];
  average: number | null;
  isOther: boolean;
}

const OTHER_LABEL = "Other";

function normalizeThemeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function themeLabel(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const cut = trimmed.length > 48 ? `${trimmed.slice(0, 48).trimEnd()}…` : trimmed;
  return cut.charAt(0).toUpperCase() + cut.slice(1);
}

/**
 * Groups repeated and similar answers into themes by normalized text;
 * one-offs collect under "Other" (kept last, never the highlighted theme).
 */
export function groupThemes(answers: readonly TextAnswer[]): Theme[] {
  const byKey = new Map<string, TextAnswer[]>();
  for (const answer of answers) {
    const key = normalizeThemeKey(answer.text) || "—";
    const list = byKey.get(key) ?? [];
    list.push(answer);
    byKey.set(key, list);
  }
  const themes: Theme[] = [];
  const other: TextAnswer[] = [];
  for (const group of byKey.values()) {
    if (group.length === 1) {
      other.push(group[0]);
      continue;
    }
    themes.push({
      label: themeLabel(group[0].text),
      answers: group,
      average: averageScore(group),
      isOther: false,
    });
  }
  if (other.length > 0) {
    themes.push({
      label: OTHER_LABEL,
      answers: other,
      average: averageScore(other),
      isOther: true,
    });
  }
  return themes;
}

function averageScore(answers: readonly TextAnswer[]): number | null {
  const scores = answers.map((a) => a.score).filter((s): s is number => s !== null);
  if (scores.length === 0) return null;
  return scores.reduce((sum, s) => sum + s, 0) / scores.length;
}

/** The largest real theme — the dashboard's "Top request" card. */
export function topTheme(themes: readonly Theme[]): Theme | null {
  let best: Theme | null = null;
  for (const theme of themes) {
    if (theme.isOther) continue;
    if (!best || theme.answers.length > best.answers.length) best = theme;
  }
  return best;
}
