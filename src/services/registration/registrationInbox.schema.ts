// Phase 2.5 — request schemas for the organizer registration inbox.
//
// Query clamping lives in the engine (`normalizeInboxQuery`); these schemas only
// establish shape and hard bounds before it runs.

import { z } from "zod";

export const registrationStatusSchema = z.enum([
  "pending",
  "payment_pending",
  "waitlisted",
  "approved",
  "checked_in",
  "rejected",
  "cancelled",
  "withdrawn",
]);

export const inboxQuerySchema = z.object({
  tournament_id: z.string().uuid(),
  tab: z.enum(["inbox", "approved", "waitlist", "rejected"]).default("inbox"),
  q: z.string().max(200).optional(),
  page: z.number().int().optional(),
  pageSize: z.number().int().optional(),
  sort: z.enum(["submitted_at", "full_name", "status", "rating", "sequence"]).optional(),
  direction: z.enum(["asc", "desc"]).optional(),
  statuses: z.array(registrationStatusSchema).max(8).optional(),
  sources: z
    .array(z.enum(["public", "organizer", "import"]))
    .max(3)
    .optional(),
  club: z.string().max(200).optional(),
  federation: z.string().max(64).optional(),
  ratingMin: z.number().int().optional(),
  ratingMax: z.number().int().optional(),
  submittedFrom: z.string().max(40).optional(),
  submittedTo: z.string().max(40).optional(),
  duplicatesOnly: z.boolean().optional(),
  minDuplicateScore: z.number().optional(),
});

export const registrationIdSchema = z.object({ registration_id: z.string().uuid() });

export const reviewSchema = z.object({
  registration_id: z.string().uuid(),
  to_status: registrationStatusSchema,
  note: z.string().trim().max(1000).nullable().default(null),
});

export const bulkReviewSchema = z.object({
  registration_ids: z.array(z.string().uuid()).min(1).max(200),
  to_status: registrationStatusSchema,
  note: z.string().trim().max(1000).nullable().default(null),
});

export const bulkDeleteSchema = z.object({
  registration_ids: z.array(z.string().uuid()).min(1).max(200),
});

export const updateAnswersSchema = z.object({
  registration_id: z.string().uuid(),
  answers: z.record(z.string(), z.unknown()),
});

export type InboxQueryRequest = z.infer<typeof inboxQuerySchema>;
