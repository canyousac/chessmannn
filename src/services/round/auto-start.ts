import { z } from "zod";

export const roundStartMinutesSchema = z.number().int().positive().max(10_080);
export const scheduleRoundStartSchema = z.object({
  round_id: z.guid(),
  minutes: roundStartMinutesSchema,
});

/** The delay is always measured from publication, never from popup submission. */
export function roundStartDeadline(publishedAt: string, minutes: number): string {
  const delay = roundStartMinutesSchema.parse(minutes);
  const published = Date.parse(publishedAt);
  if (!Number.isFinite(published)) throw new Error("Invalid publication time.");
  return new Date(published + delay * 60_000).toISOString();
}
