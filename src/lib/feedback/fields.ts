// Feedback form field model, validation and default template.
//
// The builder UX and question model are adapted from FormsLab
// (https://github.com/Ryczko/FormsLab), MIT License, Copyright (c) Ryczko.
// FormsLab itself (Next.js + MongoDB) could not be embedded, so these are
// native ChessManager components; only the design concepts are reused.

import { z } from "zod";

export const FEEDBACK_FIELD_TYPES = [
  "short_text",
  "long_text",
  "single_choice",
  "multiple_choice",
  "dropdown",
  "rating",
  "yes_no",
  "section_heading",
] as const;
export type FeedbackFieldType = (typeof FEEDBACK_FIELD_TYPES)[number];

export const FEEDBACK_FIELD_TYPE_LABELS: Record<FeedbackFieldType, string> = {
  short_text: "Short text",
  long_text: "Long text",
  single_choice: "Single choice",
  multiple_choice: "Multiple choice",
  dropdown: "Dropdown",
  rating: "Rating",
  yes_no: "Yes / No",
  section_heading: "Section heading",
};

/** Types that present a list of options the participant picks from. */
export const CHOICE_FIELD_TYPES: readonly FeedbackFieldType[] = [
  "single_choice",
  "multiple_choice",
  "dropdown",
];

/** Section headings are display-only: they never carry an answer. */
export function isAnswerableType(type: FeedbackFieldType): boolean {
  return type !== "section_heading";
}

const fieldKeySchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9_]{0,62}$/,
    "Keys start with a letter and use lowercase letters, digits, _.",
  );

/**
 * Presentation hint stored inside the field config (jsonb). It never changes
 * the answer shape, so the server-side RPC validation is unaffected:
 * - "emoji" on single_choice: options are emoji characters (FormsLab Emoji block).
 * - "stars" / "numbers" on rating: how the scale is drawn.
 */
export const FEEDBACK_FIELD_DISPLAYS = ["emoji", "stars", "numbers"] as const;
export type FeedbackFieldDisplay = (typeof FEEDBACK_FIELD_DISPLAYS)[number];

export const feedbackFieldConfigSchema = z.object({
  options: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  scale: z.number().int().min(2).max(10).optional(),
  minLabel: z.string().trim().max(60).optional(),
  maxLabel: z.string().trim().max(60).optional(),
  display: z.enum(FEEDBACK_FIELD_DISPLAYS).optional(),
});
export type FeedbackFieldConfig = z.infer<typeof feedbackFieldConfigSchema>;

/** FormsLab "Display options" (displayTitle, oneQuestionPerStep, hideProgressBar). */
export const feedbackDisplayOptionsSchema = z.object({
  displayTitle: z.boolean().default(true),
  oneQuestionPerStep: z.boolean().default(false),
  hideProgressBar: z.boolean().default(false),
});
export type FeedbackDisplayOptions = z.infer<typeof feedbackDisplayOptionsSchema>;
export const DEFAULT_DISPLAY_OPTIONS: FeedbackDisplayOptions = {
  displayTitle: true,
  oneQuestionPerStep: false,
  hideProgressBar: false,
};

/** Tolerant reader: unknown/missing values fall back to the defaults. */
export function readDisplayOptions(value: unknown): FeedbackDisplayOptions {
  const parsed = feedbackDisplayOptionsSchema.partial().safeParse(value ?? {});
  return { ...DEFAULT_DISPLAY_OPTIONS, ...(parsed.success ? parsed.data : {}) };
}

/**
 * Builder block kinds. FormsLab's four blocks (Text, Choice, Rating, Emoji)
 * come first; the rest are ChessManager-native extensions. Each maps to
 * exactly one stored native type (+ optional display hint).
 */
export const FEEDBACK_BLOCK_KINDS = [
  "short_text",
  "single_choice",
  "rating",
  "emoji",
  "long_text",
  "multiple_choice",
  "dropdown",
  "yes_no",
  "section_heading",
] as const;
export type FeedbackBlockKind = (typeof FEEDBACK_BLOCK_KINDS)[number];

export const FEEDBACK_BLOCK_LABELS: Record<FeedbackBlockKind, string> = {
  short_text: "Text",
  single_choice: "Choice",
  rating: "Rating",
  emoji: "Emoji",
  long_text: "Long text",
  multiple_choice: "Multiple choice",
  dropdown: "Dropdown",
  yes_no: "Yes / No",
  section_heading: "Section heading",
};

export const DEFAULT_EMOJIS = ["😡", "🙁", "😐", "🙂", "😍"];

export function blockKindOf(field: Pick<FeedbackField, "type" | "config">): FeedbackBlockKind {
  if (field.type === "single_choice" && field.config.display === "emoji") return "emoji";
  return field.type;
}

/** Fresh config for a block kind. */
export function defaultConfigFor(kind: FeedbackBlockKind): FeedbackFieldConfig {
  switch (kind) {
    case "emoji":
      return { options: [...DEFAULT_EMOJIS], display: "emoji" };
    case "single_choice":
    case "multiple_choice":
    case "dropdown":
      return { options: ["Option 1", "Option 2"] };
    case "rating":
      return { scale: 5, display: "stars" };
    default:
      return {};
  }
}

export function storedTypeOf(kind: FeedbackBlockKind): FeedbackFieldType {
  return kind === "emoji" ? "single_choice" : kind;
}

/**
 * Change a question's block kind explicitly: compatible configuration (text
 * options between choice kinds, rating labels) is kept, everything else is
 * reset to the new kind's defaults. Headings are never required.
 */
export function changeFieldKind(field: FeedbackField, kind: FeedbackBlockKind): FeedbackField {
  const from = blockKindOf(field);
  if (from === kind) return field;
  const textChoice: FeedbackBlockKind[] = ["single_choice", "multiple_choice", "dropdown"];
  let config = defaultConfigFor(kind);
  if (textChoice.includes(from) && textChoice.includes(kind) && field.config.options) {
    config = { options: [...field.config.options] };
  }
  return {
    ...field,
    type: storedTypeOf(kind),
    required: kind === "section_heading" ? false : field.required,
    config,
  };
}

export const feedbackFieldSchema = z
  .object({
    key: fieldKeySchema,
    label: z.string().trim().min(1, "Enter a question.").max(300),
    helpText: z.string().trim().max(500).optional(),
    type: z.enum(FEEDBACK_FIELD_TYPES),
    required: z.boolean(),
    config: feedbackFieldConfigSchema.default({}),
  })
  .superRefine((field, ctx) => {
    if (CHOICE_FIELD_TYPES.includes(field.type)) {
      const options = field.config.options ?? [];
      if (options.length < 2) {
        ctx.addIssue({
          code: "custom",
          message: "Choice questions need at least two options.",
          path: ["config", "options"],
        });
      }
    }
    if (field.type === "section_heading" && field.required) {
      ctx.addIssue({
        code: "custom",
        message: "Headings cannot be required.",
        path: ["required"],
      });
    }
  });
export type FeedbackField = z.infer<typeof feedbackFieldSchema>;

export const feedbackFormSettingsSchema = z.object({
  title: z.string().trim().min(2, "Enter a title (at least 2 characters).").max(120),
  description: z.string().trim().max(2000).optional(),
  thankYouMessage: z.string().trim().max(1000).optional(),
});
export type FeedbackFormSettings = z.infer<typeof feedbackFormSettingsSchema>;

/** Validate a whole builder form; returns human-readable errors per field. */
export function validateFeedbackFields(fields: readonly FeedbackField[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  fields.forEach((field, index) => {
    const parsed = feedbackFieldSchema.safeParse(field);
    if (!parsed.success) {
      errors.push(
        `Question ${index + 1}: ${parsed.error.issues[0]?.message ?? "invalid configuration"}`,
      );
      return;
    }
    if (seen.has(field.key)) errors.push(`Question ${index + 1}: duplicate key "${field.key}".`);
    seen.add(field.key);
  });
  if (!fields.some((field) => isAnswerableType(field.type))) {
    errors.push("Add at least one answerable question.");
  }
  return errors;
}

/** Answer payload validation, mirroring the server-side RPC rules. */
export function validateFeedbackAnswers(
  fields: readonly FeedbackField[],
  answers: Record<string, unknown>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (!isAnswerableType(field.type)) continue;
    const value = answers[field.key];
    const empty =
      value === undefined ||
      value === null ||
      value === "" ||
      (Array.isArray(value) && value.length === 0);
    if (empty) {
      if (field.required) errors[field.key] = "This question is required.";
      continue;
    }
    switch (field.type) {
      case "short_text":
        if (typeof value !== "string" || value.length > 2000)
          errors[field.key] = "Enter up to 2000 characters.";
        break;
      case "long_text":
        if (typeof value !== "string" || value.length > 5000)
          errors[field.key] = "Enter up to 5000 characters.";
        break;
      case "single_choice":
      case "dropdown":
        if (typeof value !== "string" || !(field.config.options ?? []).includes(value))
          errors[field.key] = "Choose one of the options.";
        break;
      case "multiple_choice": {
        const options = field.config.options ?? [];
        if (
          !Array.isArray(value) ||
          value.some((item) => typeof item !== "string" || !options.includes(item))
        )
          errors[field.key] = "Choose from the listed options.";
        break;
      }
      case "rating": {
        const scale = field.config.scale ?? 5;
        if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > scale)
          errors[field.key] = `Choose a rating between 1 and ${scale}.`;
        break;
      }
      case "yes_no":
        if (typeof value !== "boolean") errors[field.key] = "Choose yes or no.";
        break;
    }
  }
  return errors;
}

let keyCounter = 0;
/** Unique, schema-valid field key for a new builder row. */
export function newFieldKey(): string {
  keyCounter += 1;
  return `q_${Date.now().toString(36)}_${keyCounter}`;
}

/** Starter template: two questions; organizers can change every part of it. */
export function defaultFeedbackFields(): FeedbackField[] {
  return [
    {
      key: "rating",
      label: "How would you rate us?",
      type: "single_choice",
      required: true,
      config: defaultConfigFor("emoji"),
    },
    {
      key: "improve",
      label: "How can we improve?",
      type: "long_text",
      required: false,
      config: {},
    },
  ];
}

/** Groups fields into steps: each answerable question starts a step; headings lead into the next. */
export function buildSteps(fields: readonly FeedbackField[]): FeedbackField[][] {
  const steps: FeedbackField[][] = [];
  let pending: FeedbackField[] = [];
  for (const field of fields) {
    pending.push(field);
    if (isAnswerableType(field.type)) {
      steps.push(pending);
      pending = [];
    }
  }
  if (pending.length > 0) {
    if (steps.length > 0) steps[steps.length - 1].push(...pending);
    else steps.push(pending);
  }
  return steps;
}
