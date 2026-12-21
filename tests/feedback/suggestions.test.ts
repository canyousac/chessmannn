import { describe, expect, it } from "vitest";
import {
  IMPROVEMENT_SUGGESTIONS,
  SUGGESTION_CHIP_COUNT,
  appendSuggestion,
  drawSuggestions,
  isImprovementField,
  replaceSuggestion,
} from "@/lib/feedback/suggestions";
import type { FeedbackField } from "@/lib/feedback/fields";

const field = (over: Partial<FeedbackField>): FeedbackField => ({
  key: "q1",
  label: "Question",
  type: "long_text",
  required: false,
  config: {},
  ...over,
});

describe("isImprovementField", () => {
  it("matches improvement long-text questions by key", () => {
    expect(isImprovementField(field({ key: "improve" }))).toBe(true);
    expect(isImprovementField(field({ key: "anything_more" }))).toBe(true);
    expect(isImprovementField(field({ key: "biggest_problem" }))).toBe(true);
  });

  it("matches by label regardless of key", () => {
    expect(isImprovementField(field({ label: "What can we improve?" }))).toBe(true);
  });

  it("never matches other question types or unrelated labels", () => {
    expect(isImprovementField(field({ type: "short_text", key: "improve" }))).toBe(false);
    expect(isImprovementField(field({ key: "rating", label: "Rate the venue" }))).toBe(false);
  });
});

describe("appendSuggestion", () => {
  it("starts an empty answer with the suggestion", () => {
    expect(appendSuggestion("", IMPROVEMENT_SUGGESTIONS[0])).toBe(IMPROVEMENT_SUGGESTIONS[0]);
  });

  it("appends on a new line without trailing blank space", () => {
    expect(appendSuggestion("Good event  ", "Rounds started late")).toBe(
      "Good event\nRounds started late",
    );
  });
});

describe("suggestion pool", () => {
  it("holds 30 unique real-world challenges", () => {
    expect(IMPROVEMENT_SUGGESTIONS).toHaveLength(30);
    expect(new Set(IMPROVEMENT_SUGGESTIONS).size).toBe(30);
  });
});

describe("drawSuggestions", () => {
  it("draws at most 3 unique suggestions", () => {
    const drawn = drawSuggestions(new Set(), SUGGESTION_CHIP_COUNT);
    expect(drawn).toHaveLength(SUGGESTION_CHIP_COUNT);
    expect(new Set(drawn).size).toBe(SUGGESTION_CHIP_COUNT);
  });

  it("never draws excluded suggestions", () => {
    const excluded = new Set(IMPROVEMENT_SUGGESTIONS.slice(0, 25));
    const drawn = drawSuggestions(excluded, SUGGESTION_CHIP_COUNT);
    for (const s of drawn) expect(excluded.has(s)).toBe(false);
  });

  it("returns fewer when the remaining pool is small", () => {
    const excluded = new Set(IMPROVEMENT_SUGGESTIONS.slice(0, 29));
    expect(drawSuggestions(excluded, SUGGESTION_CHIP_COUNT)).toHaveLength(1);
  });
});

describe("replaceSuggestion", () => {
  it("swaps the tapped chip for one not currently shown", () => {
    const shown = IMPROVEMENT_SUGGESTIONS.slice(0, 3);
    const next = replaceSuggestion(shown, shown[1]);
    expect(next).toHaveLength(3);
    expect(next[0]).toBe(shown[0]);
    expect(next[2]).toBe(shown[2]);
    expect(shown).not.toContain(next[1]);
  });

  it("drops the tapped chip when the pool is exhausted", () => {
    const shown = IMPROVEMENT_SUGGESTIONS.slice(0, 3);
    const exhausted = replaceSuggestion(shown, shown[0], Math.random, shown);
    expect(exhausted).toEqual([shown[1], shown[2]]);
  });
});
