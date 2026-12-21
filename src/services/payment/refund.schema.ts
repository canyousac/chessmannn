// Phase 8.4 — request schemas for the refund server workflow.
//
// Shape and hard bounds only. No refund rule is duplicated here: eligibility,
// the refundable balance, idempotency and transition legality all live in
// src/lib/payment/refund.ts and in the SQL functions that mirror it.

import { z } from "zod";

export const requestRefundSchema = z.object({
  payment_id: z.string().uuid(),
  /** Integer MINOR units (paise), exactly as the Phase 8.1 domain defines money. */
  amount_minor: z.number().int().positive().max(100_000_000),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/),
  reason: z.string().trim().min(1).max(1000),
  internal_note: z.string().trim().max(1000).nullable().default(null),
  /**
   * Optional client-supplied key so a retried submit reaches the SAME refund
   * instead of creating a second one. When omitted the database mints the
   * deterministic `cm_<paymentId>_r<attempt>` key.
   */
  idempotency_key: z.string().trim().min(1).max(128).optional(),
});

export type RequestRefundInput = z.infer<typeof requestRefundSchema>;

export const paymentRefundListSchema = z.object({ payment_id: z.string().uuid() });
export const refundReconcileSchema = z.object({ refund_id: z.string().uuid() });
