// Phase 2.4 — request/response schemas for the public registration service.
//
// Field-level answer validation is NOT duplicated here: the engine compiler
// (`buildRegistrationSchema`) validates answers inside the server function.

import { z } from "zod";
import { SUBMISSION_KEY_PATTERN } from "@/lib/registration/submissionGuard";

export const publicTokenSchema = z.object({
  token: z
    .string()
    .trim()
    .min(16)
    .max(64)
    .regex(/^[a-f0-9]+$/i, "Invalid registration link"),
});

export const publicSubmitSchema = publicTokenSchema.extend({
  answers: z.record(z.string(), z.unknown()),
  /** Honeypot: must stay empty. Bots fill every input they find. */
  website: z.string().max(200).optional().default(""),
  /** One key per logical submission attempt; retries reuse it (idempotency). */
  submissionKey: z.string().regex(SUBMISSION_KEY_PATTERN).optional(),
});

export type PublicSubmitInput = z.infer<typeof publicSubmitSchema>;
