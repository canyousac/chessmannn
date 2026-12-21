// Phase 3.5 — request schemas for the organizer payment verification workspace.
//
// Domain rules are NOT duplicated here: query clamping lives in
// `normalizeVerificationQuery` and transition legality in the payment state
// machine. These schemas only guarantee shape and hard bounds.

import { z } from "zod";

import {
  ORGANIZER_INBOX_BUCKETS,
  ORGANIZER_METHOD_FILTERS,
  PAYMENT_DECISIONS,
  VERIFICATION_TABS,
} from "@/lib/payment";

export const verificationTabSchema = z.enum(VERIFICATION_TABS as unknown as [string, ...string[]]);

export const paymentDecisionSchema = z.enum(PAYMENT_DECISIONS as unknown as [string, ...string[]]);

export const paymentInboxQuerySchema = z.object({
  tournament_id: z.string().uuid(),
  tab: verificationTabSchema.default("pending"),
  // Phase 7.5 — organizer inbox view + read-only method filter. Both optional:
  // callers that only send `tab` keep their existing behaviour.
  view: z.enum(["all", ...ORGANIZER_INBOX_BUCKETS]).optional(),
  method: z.enum(ORGANIZER_METHOD_FILTERS as unknown as [string, ...string[]]).optional(),
  q: z.string().max(200).optional(),
  page: z.number().int().optional(),
  pageSize: z.number().int().optional(),
  sort: z.enum(["submitted_at", "amount", "registration_number"]).optional(),
  direction: z.enum(["asc", "desc"]).optional(),
  submittedFrom: z.string().max(40).optional(),
  submittedTo: z.string().max(40).optional(),
});

export type PaymentInboxQueryRequest = z.infer<typeof paymentInboxQuerySchema>;

export const paymentIdSchema = z.object({ payment_id: z.string().uuid() });

export const decidePaymentSchema = z.object({
  payment_id: z.string().uuid(),
  decision: paymentDecisionSchema,
  note: z.string().trim().max(2000).nullable().default(null),
});

export const bulkDecidePaymentSchema = z.object({
  payment_ids: z.array(z.string().uuid()).min(1).max(200),
  decision: paymentDecisionSchema,
  note: z.string().trim().max(2000).nullable().default(null),
});

export const savePaymentReviewSchema = z.object({
  payment_id: z.string().uuid(),
  internal_notes: z.string().trim().max(2000).nullable().default(null),
});
