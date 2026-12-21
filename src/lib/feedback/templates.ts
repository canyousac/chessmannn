// Native feedback templates. "Product Review" and "Product Abandonment" are
// adapted from FormsLab (https://github.com/Ryczko/FormsLab, MIT License,
// Copyright (c) 2022 Konrad Ryczko). FormsLab's logic jumps are not part of
// ChessManager's model, so the branch-only questions are kept optional.

import { defaultFeedbackFields, type FeedbackField } from "./fields";

export type FeedbackTemplateId = "blank" | "post_event" | "product_review" | "product_abandonment";

export interface FeedbackTemplate {
  id: FeedbackTemplateId;
  name: string;
  title: string;
  description: string;
  fields: () => FeedbackField[];
}

export const FEEDBACK_TEMPLATES: readonly FeedbackTemplate[] = [
  {
    id: "blank",
    name: "Blank form",
    title: "Share your feedback",
    description: "Start from scratch.",
    fields: () => [],
  },
  {
    id: "post_event",
    name: "Post-event feedback",
    title: "Share your feedback",
    description: "Ratings for the event, organization, venue and pairings.",
    fields: defaultFeedbackFields,
  },
  {
    id: "product_review",
    name: "Event review",
    title: "Event review",
    description: "One rating plus follow-up comments.",
    fields: () => [
      {
        key: "rating",
        label: "How would you rate our event?",
        type: "rating",
        required: true,
        config: { scale: 5, display: "stars" },
      },
      {
        key: "anything_more",
        label: "Happy to hear 🎉 Anything more you want to say? 😊",
        type: "long_text",
        required: false,
        config: {},
      },
      {
        key: "improve",
        label: "What can we improve?",
        type: "long_text",
        required: false,
        config: {},
      },
    ],
  },
  {
    id: "product_abandonment",
    name: "Why players leave",
    title: "Why did you stop playing with us?",
    description: "Understand why participants did not return.",
    fields: () => [
      {
        key: "reason",
        label: "Why did you stop playing in our events?",
        type: "single_choice",
        required: true,
        config: {
          options: [
            "I did not get much value out of it",
            "I expected something else",
            "It is too expensive for me",
            "I do not want to give details",
          ],
        },
      },
      {
        key: "biggest_problem",
        label: "Sorry to hear 😟 What was the biggest problem?",
        type: "long_text",
        required: false,
        config: {},
      },
      {
        key: "fair_price",
        label: "What entry fee would you be satisfied with?",
        type: "short_text",
        required: false,
        config: {},
      },
    ],
  },
];

export function getFeedbackTemplate(id: FeedbackTemplateId): FeedbackTemplate {
  return FEEDBACK_TEMPLATES.find((t) => t.id === id) ?? FEEDBACK_TEMPLATES[0];
}
