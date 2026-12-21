import { z } from "zod";
import {
  IMPLEMENTED_PLAYOFF_TYPES,
  PLAYOFF_MATCH_RESULTS,
  PLAYOFF_PURPOSES,
  PLAYOFF_TYPES,
} from "./playoffs.types";

/** Only implemented types may be created; the enum keeps the rest reserved. */
export const playoffTypeSchema = z.enum(PLAYOFF_TYPES);
export const implementedPlayoffTypeSchema = z.enum(IMPLEMENTED_PLAYOFF_TYPES);
export const playoffPurposeSchema = z.enum(PLAYOFF_PURPOSES);
export const playoffMatchResultSchema = z.enum(PLAYOFF_MATCH_RESULTS);

export const createPlayoffSchema = z.object({
  tournament_id: z.guid(),
  name: z.string().trim().min(1).max(120).optional(),
  type: implementedPlayoffTypeSchema.default("single_elimination"),
  purpose: playoffPurposeSchema.default("champion"),
  notes: z.string().trim().max(1000).optional(),
  /**
   * Player ids in seed order (seed 1 first). 2–8 players; the bracket pads to
   * the next power of two and gives the top seeds byes.
   */
  player_ids: z
    .array(z.guid())
    .min(2, "A playoff needs at least 2 players")
    .max(8, "Phase 14 supports at most 8 players")
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate player in playoff selection"),
});
export type CreatePlayoffInput = z.infer<typeof createPlayoffSchema>;

export const playoffQuerySchema = z.object({
  tournament_id: z.guid(),
  purpose: playoffPurposeSchema.optional(),
});

export const playoffIdSchema = z.object({ playoff_id: z.guid() });

export const recordPlayoffResultSchema = z.object({
  match_id: z.guid(),
  result: playoffMatchResultSchema,
});
export type RecordPlayoffResultInput = z.infer<typeof recordPlayoffResultSchema>;

export const clearPlayoffResultSchema = z.object({ match_id: z.guid() });

export const updatePlayoffSchema = z.object({
  playoff_id: z.guid(),
  name: z.string().trim().min(1).max(120).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
