import { z } from "zod";

export const dashboardPeriodSchema = z.object({
  period: z.enum([
    "this-month",
    "last-month",
    "last-3-months",
    "last-6-months",
    "last-12-months",
    "this-year",
  ]),
  /**
   * IANA timezone of the viewer (e.g. "Asia/Kolkata"). Calendar months are
   * resolved in this zone so a record created near local midnight lands in the
   * month the organizer sees on their own calendar. Falls back to UTC.
   */
  timeZone: z.string().min(1).max(64).optional(),
});

export type DashboardPeriodInput = z.infer<typeof dashboardPeriodSchema>;
