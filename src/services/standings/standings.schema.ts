import { z } from "zod";

export const standingsQuerySchema = z.object({
  tournament_id: z.guid(),
  through_round: z.number().int().min(0).max(50).optional(),
});
export type StandingsQuery = z.infer<typeof standingsQuerySchema>;

export const crossTableQuerySchema = z.object({
  tournament_id: z.guid(),
});
export type CrossTableQuery = z.infer<typeof crossTableQuerySchema>;
