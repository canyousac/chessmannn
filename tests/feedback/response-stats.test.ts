import { describe, expect, it } from "vitest";
import type { FeedbackField } from "@/lib/feedback/fields";
import {
  dailyCounts,
  groupThemes,
  ratingScoreOf,
  ratingSpecOf,
  satisfactionSplit,
  topTheme,
} from "@/lib/feedback/responseStats";

const emojiField: FeedbackField = {
  key: "rating",
  label: "How would you rate us?",
  type: "single_choice",
  required: true,
  config: { options: ["😡", "🙁", "😐", "🙂", "😍"], display: "emoji" },
};

const starField: FeedbackField = {
  key: "stars",
  label: "Rate the venue",
  type: "rating",
  required: false,
  config: { scale: 5, display: "stars" },
};

describe("ratingSpecOf", () => {
  it("prefers the first emoji or rating field in form order", () => {
    expect(ratingSpecOf([emojiField, starField])?.fieldKey).toBe("rating");
    expect(ratingSpecOf([starField, emojiField])?.fieldKey).toBe("stars");
  });

  it("returns null when no rated question exists", () => {
    const text: FeedbackField = {
      key: "improve",
      label: "How can we improve?",
      type: "long_text",
      required: false,
      config: {},
    };
    expect(ratingSpecOf([text])).toBeNull();
  });
});

describe("ratingScoreOf", () => {
  const spec = ratingSpecOf([emojiField])!;

  it("scores an emoji answer by its position on the scale", () => {
    expect(spec.scale).toBe(5);
    expect(ratingScoreOf(spec, [{ field_key: "rating", value: "😡" }])).toBe(1);
    expect(ratingScoreOf(spec, [{ field_key: "rating", value: "😍" }])).toBe(5);
  });

  it("scores a numeric rating answer directly", () => {
    const stars = ratingSpecOf([starField])!;
    expect(ratingScoreOf(stars, [{ field_key: "stars", value: 4 }])).toBe(4);
    expect(ratingScoreOf(stars, [{ field_key: "stars", value: 9 }])).toBeNull();
  });

  it("returns null for missing or unknown answers", () => {
    expect(ratingScoreOf(spec, [])).toBeNull();
    expect(ratingScoreOf(spec, [{ field_key: "rating", value: "🤖" }])).toBeNull();
  });
});

describe("satisfactionSplit", () => {
  it("buckets a 5-point scale as 1-2 negative, 3 neutral, 4-5 positive", () => {
    const split = satisfactionSplit([1, 2, 3, 4, 5], 5);
    expect(split).toEqual({ negative: 2, neutral: 1, positive: 2, total: 5 });
  });
});

describe("dailyCounts", () => {
  it("counts submissions into the last 7 calendar days, oldest first", () => {
    const now = new Date(2026, 9, 22, 12, 0, 0); // Oct 22 2026, local noon
    const counts = dailyCounts(
      [
        new Date(2026, 9, 22, 9, 0, 0).toISOString(), // today
        new Date(2026, 9, 20, 9, 0, 0).toISOString(), // 2 days ago
        new Date(2026, 9, 20, 18, 0, 0).toISOString(), // 2 days ago
        new Date(2026, 9, 10, 9, 0, 0).toISOString(), // outside window
      ],
      7,
      now,
    );
    expect(counts).toEqual([0, 0, 0, 0, 2, 0, 1]);
  });
});

describe("groupThemes", () => {
  it("groups repeated answers case-insensitively and sends one-offs to Other", () => {
    const themes = groupThemes([
      { text: "Need to supply water", score: 4 },
      { text: "need to supply water!", score: 4 },
      { text: "Need to supply water", score: 5 },
      { text: "Gugg", score: 4 },
    ]);
    const water = themes.find((t) => !t.isOther);
    const other = themes.find((t) => t.isOther);
    expect(water?.answers).toHaveLength(3);
    expect(water?.average).toBeCloseTo((4 + 4 + 5) / 3);
    expect(other?.answers).toHaveLength(1);
  });

  it("keeps themes without ratings averaging null", () => {
    const themes = groupThemes([
      { text: "More boards", score: null },
      { text: "More boards", score: null },
    ]);
    expect(themes[0].average).toBeNull();
  });
});

describe("topTheme", () => {
  it("returns the largest real theme, never Other", () => {
    const themes = groupThemes([
      { text: "Water supply", score: 4 },
      { text: "Water supply", score: 4 },
      { text: "Solo gripe", score: 1 },
      { text: "Another one-off", score: 2 },
    ]);
    expect(topTheme(themes)?.label).toBe("Water supply");
    expect(topTheme(themes)?.isOther).toBe(false);
  });

  it("returns null when every answer is a one-off", () => {
    const themes = groupThemes([
      { text: "Only this", score: 3 },
      { text: "Only that", score: 4 },
    ]);
    expect(topTheme(themes)).toBeNull();
  });
});
