// Phase 6.0 Sprint 1 — check-in read schema.
// Phase 6.0 Sprint 2 — scan validation + QR check-in input.

import { z } from "zod";

export const checkInQuerySchema = z.object({
  tournament_id: z.string().uuid(),
});

export type CheckInQueryInput = z.infer<typeof checkInQuerySchema>;

/** Raw QR payload as read by the scanner — parsed server-side, never trusted. */
export const scanCheckInSchema = z.object({
  tournament_id: z.string().uuid(),
  payload: z.string().min(1).max(512),
});

export type ScanCheckInInput = z.infer<typeof scanCheckInSchema>;

/** Confirmed check-in. The registration is re-validated before the write. */
export const confirmCheckInSchema = z.object({
  tournament_id: z.string().uuid(),
  registration_id: z.string().uuid(),
  method: z.enum(["manual", "qr", "kiosk", "import"]).default("qr"),
});

export type ConfirmCheckInInput = z.infer<typeof confirmCheckInSchema>;

/** Phase 6.0 Sprint 3 — manual (non-QR) validation of a roster registration. */
export const registrationCheckInSchema = z.object({
  tournament_id: z.string().uuid(),
  registration_id: z.string().uuid(),
});

export type RegistrationCheckInInput = z.infer<typeof registrationCheckInSchema>;

/**
 * Phase 6.0 Sprint 4 — bulk manual check-in. Capped so one request stays a
 * single round trip; the UI batches larger selections.
 */
export const bulkCheckInSchema = z.object({
  tournament_id: z.string().uuid(),
  registration_ids: z.array(z.string().uuid()).min(1).max(500),
  method: z.enum(["manual", "qr", "kiosk", "import"]).default("manual"),
});

export type BulkCheckInInput = z.infer<typeof bulkCheckInSchema>;

/** Phase 6.0 Sprint 4 — reverses an attendance mark. */
export const undoCheckInSchema = z.object({
  tournament_id: z.string().uuid(),
  registration_id: z.string().uuid(),
});

export type UndoCheckInInput = z.infer<typeof undoCheckInSchema>;
