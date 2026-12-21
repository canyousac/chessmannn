import { describe, expect, it } from "vitest";
import {
  blockKindOf,
  defaultFeedbackFields,
  feedbackFieldSchema,
  newFieldKey,
  validateFeedbackAnswers,
  validateFeedbackFields,
  type FeedbackField,
} from "@/lib/feedback/fields";

const base: FeedbackField = {
  key: "q1",
  label: "How was it?",
  type: "short_text",
  required: true,
  config: {},
};

describe("feedbackFieldSchema", () => {
  it("accepts a valid short text field", () => {
    expect(feedbackFieldSchema.safeParse(base).success).toBe(true);
  });

  it("rejects choice fields with fewer than two options", () => {
    const field: FeedbackField = {
      ...base,
      type: "single_choice",
      config: { options: ["Only one"] },
    };
    expect(feedbackFieldSchema.safeParse(field).success).toBe(false);
  });

  it("rejects a required section heading", () => {
    const field: FeedbackField = { ...base, type: "section_heading", required: true };
    expect(feedbackFieldSchema.safeParse(field).success).toBe(false);
  });

  it("rejects invalid field keys", () => {
    expect(feedbackFieldSchema.safeParse({ ...base, key: "Bad Key!" }).success).toBe(false);
  });
});

describe("validateFeedbackFields", () => {
  it("flags duplicate keys", () => {
    const fields = [base, { ...base, label: "Again" }];
    expect(validateFeedbackFields(fields).some((e) => e.includes("duplicate key"))).toBe(true);
  });

  it("requires at least one answerable question", () => {
    const heading: FeedbackField = { ...base, type: "section_heading", required: false };
    expect(validateFeedbackFields([heading]).some((e) => e.includes("answerable"))).toBe(true);
  });

  it("accepts the default template", () => {
    expect(validateFeedbackFields(defaultFeedbackFields())).toEqual([]);
  });

  it("asks the improvement question as a long written answer", () => {
    const improve = defaultFeedbackFields().find((field) => field.key === "improve");
    expect(improve?.type).toBe("long_text");
  });

  it("defaults the rating question to Emoji", () => {
    const rating = defaultFeedbackFields()[0];
    expect(blockKindOf(rating)).toBe("emoji");
    expect(rating.config.options).toEqual(["😡", "🙁", "😐", "🙂", "😍"]);
    expect(validateFeedbackAnswers([rating], { rating: "🙂" })).toEqual({});
    expect(validateFeedbackAnswers([rating], { rating: 4 })).toHaveProperty("rating");
  });

  it("generates unique schema-valid keys", () => {
    const keys = new Set([newFieldKey(), newFieldKey(), newFieldKey()]);
    expect(keys.size).toBe(3);
    for (const key of keys) {
      expect(/^[a-z][a-z0-9_]{0,62}$/.test(key)).toBe(true);
    }
  });
});

describe("validateFeedbackAnswers", () => {
  it("requires required answers", () => {
    expect(validateFeedbackAnswers([base], {})).toEqual({ q1: "This question is required." });
  });

  it("skips optional empty answers", () => {
    const optional = { ...base, required: false };
    expect(validateFeedbackAnswers([optional], {})).toEqual({});
  });

  it("rejects out-of-range ratings", () => {
    const rating: FeedbackField = { ...base, type: "rating", config: { scale: 5 } };
    expect(validateFeedbackAnswers([rating], { q1: 6 })).toHaveProperty("q1");
    expect(validateFeedbackAnswers([rating], { q1: 4 })).toEqual({});
  });

  it("rejects single-choice values outside the options", () => {
    const choice: FeedbackField = {
      ...base,
      type: "single_choice",
      config: { options: ["Good", "Bad"] },
    };
    expect(validateFeedbackAnswers([choice], { q1: "Other" })).toHaveProperty("q1");
    expect(validateFeedbackAnswers([choice], { q1: "Good" })).toEqual({});
  });

  it("rejects multiple-choice arrays containing unknown options", () => {
    const multi: FeedbackField = {
      ...base,
      type: "multiple_choice",
      config: { options: ["A", "B"] },
    };
    expect(validateFeedbackAnswers([multi], { q1: ["A", "C"] })).toHaveProperty("q1");
    expect(validateFeedbackAnswers([multi], { q1: ["A", "B"] })).toEqual({});
  });

  it("validates yes/no answers as booleans", () => {
    const yn: FeedbackField = { ...base, type: "yes_no" };
    expect(validateFeedbackAnswers([yn], { q1: "yes" })).toHaveProperty("q1");
    expect(validateFeedbackAnswers([yn], { q1: true })).toEqual({});
  });

  it("enforces text length limits", () => {
    expect(validateFeedbackAnswers([base], { q1: "x".repeat(2001) })).toHaveProperty("q1");
  });
});
