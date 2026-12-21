// Phase 4 — request schemas for registration confirmation (ADR-0031).

import { z } from "zod";

export const confirmationStateSchema = z.object({ registration_id: z.string().uuid() });

export const confirmRegistrationSchema = z.object({
  registration_id: z.string().uuid(),
  note: z.string().trim().max(1000).nullable().default(null),
});

export const publicRegistrationStatusSchema = z.object({
  token: z.string().min(24).max(64),
});
