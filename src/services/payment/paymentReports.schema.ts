// Phase 3.6 — request schema for the payment reporting read.
//
// Shape and hard bounds only. Window clamping is also enforced in SQL
// (`least(greatest(days, 1), 365)`), so an out-of-range value can never widen
// the aggregate scan even if this schema is bypassed.

import { z } from "zod";

export const paymentReportSchema = z.object({
  tournament_id: z.string().uuid(),
  days: z.number().int().min(1).max(365).default(30),
});

export type PaymentReportRequest = z.infer<typeof paymentReportSchema>;
