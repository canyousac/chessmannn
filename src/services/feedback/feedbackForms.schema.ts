// Input schemas for the feedback form server functions.

import { z } from "zod";
import {
  feedbackDisplayOptionsSchema,
  feedbackFieldSchema,
  feedbackFormSettingsSchema,
} from "@/lib/feedback/fields";

const uuid = z.string().uuid();

/** A form is addressed by its target: one event, or one tournament. */
export const feedbackFormTargetSchema = z
  .object({
    event_id: uuid.optional(),
    tournament_id: uuid.optional(),
  })
  .refine((value) => (value.event_id ? 1 : 0) + (value.tournament_id ? 1 : 0) === 1, {
    message: "Provide exactly one of event_id or tournament_id.",
  });

export const saveFeedbackFormSchema = z
  .object({
    event_id: uuid.optional(),
    tournament_id: uuid.optional(),
    settings: feedbackFormSettingsSchema,
    fields: z.array(feedbackFieldSchema).max(100),
    displayOptions: feedbackDisplayOptionsSchema.optional(),
  })
  .refine((value) => (value.event_id ? 1 : 0) + (value.tournament_id ? 1 : 0) === 1, {
    message: "Provide exactly one of event_id or tournament_id.",
  });

export const feedbackFormIdSchema = z.object({ form_id: uuid });

export const deleteFeedbackFormSchema = z.object({
  form_id: uuid,
  confirmation: z.string(),
});

export const listFeedbackResponsesSchema = z.object({
  form_id: uuid,
  /** Optional client-side convenience filter; the dashboard can also filter locally. */
  search: z.string().trim().max(200).optional(),
});

export const feedbackInvitationSchema = z.object({
  kind: z.enum(["event", "tournament"]),
  slug: z.string().trim().min(1).max(200),
});

export const publicFeedbackFormSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{32}$/, "Invalid feedback link."),
});

export const submitFeedbackSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{32}$/, "Invalid feedback link."),
  answers: z.record(z.string(), z.unknown()),
  /** Best-effort anonymous dedupe token generated in the browser. */
  clientToken: z
    .string()
    .trim()
    .regex(/^[0-9a-f-]{36}$/, "Invalid client token.")
    .optional(),
});
