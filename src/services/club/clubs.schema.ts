import { z } from "zod";
import { playerTypeSchema } from "@/services/player/players.schema";

const nameSchema = z.string().min(1).max(200);

const descriptionSchema = z
  .string()
  .max(2000)
  .transform((v) => (v.trim() === "" ? null : v.trim()))
  .nullable()
  .optional();

const logoUrlSchema = z
  .string()
  .max(2000)
  .transform((v) => (v.trim() === "" ? null : v.trim()))
  .nullable()
  .optional();

export const clubInputSchema = z.object({
  name: nameSchema.transform((v) => v.trim()),
  description: descriptionSchema,
  logo_url: logoUrlSchema,
});
export type ClubInput = z.infer<typeof clubInputSchema>;

export const clubIdSchema = z.object({ id: z.guid() });

export const updateClubSchema = z.object({
  id: z.guid(),
  patch: clubInputSchema.partial(),
});

export const duplicateClubSchema = z.object({
  id: z.guid(),
  name: nameSchema.transform((v) => v.trim()).optional(),
});

const playerIds = z.array(z.guid()).max(10000);

export const membershipSchema = z.object({
  club_id: z.guid(),
  player_ids: playerIds.min(1),
});

export const replaceMembersSchema = z.object({
  club_id: z.guid(),
  player_ids: playerIds,
});

export const searchListsSchema = z.object({ search: z.string().max(200).optional() }).optional();

export const enrollmentFilterModeSchema = z.enum(["all", "enrolled", "not_enrolled"]);

export const searchPlayersPageSchema = z.object({
  search: z.string().max(200).optional(),
  clubId: z.guid().nullable().optional(),
  federation: z.string().max(100).nullable().optional(),
  ratingMin: z.coerce.number().int().min(0).max(4000).nullable().optional(),
  ratingMax: z.coerce.number().int().min(0).max(4000).nullable().optional(),
  playerType: playerTypeSchema.nullable().optional(),
  /** Source club whose members form the candidate pool. */
  sourceClubId: z.guid().nullable().optional(),
  sourceTournamentId: z.guid().nullable().optional(),
  tournamentId: z.guid().nullable().optional(),
  enrollment: enrollmentFilterModeSchema.default("all"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type SearchPlayersPageInput = z.infer<typeof searchPlayersPageSchema>;
