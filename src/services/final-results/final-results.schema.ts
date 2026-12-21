import { z } from "zod";

export const finalResultsQuerySchema = z.object({
  tournament_id: z.guid(),
});
export type FinalResultsQuery = z.infer<typeof finalResultsQuerySchema>;
