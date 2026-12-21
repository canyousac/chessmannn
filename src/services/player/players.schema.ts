import { z } from "zod";
import { nullableIdentifier } from "@/lib/registration/federationIds";

export const playerTypeSchema = z.enum(["generic", "fide", "cfc"]);

const trimmedNullable = z
  .string()
  .max(200)
  .transform((v) => (v.trim() === "" ? null : v.trim()))
  .nullable()
  .optional();

const dateNullable = z
  .string()
  .transform((v) => (v.trim() === "" ? null : v.trim()))
  .nullable()
  .optional()
  .refine((v) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v), { message: "dob must be YYYY-MM-DD" });

export const playerInputSchema = z.object({
  name: z.string().min(1).max(200),
  rating: z.coerce.number().int().min(0).max(4000).default(0),
  player_type: playerTypeSchema.default("generic"),
  external_id: trimmedNullable,
  fide_id: nullableIdentifier("fide_id"),
  aicf_id: nullableIdentifier("aicf_id"),
  ksca_id: nullableIdentifier("ksca_id"),
  gender: trimmedNullable,
  dob: dateNullable,
  phone: trimmedNullable,
  email: trimmedNullable,
  federation: trimmedNullable,
  club_id: z.guid().nullable().optional(),
  /** Slug of a chosen avatar from the bundled IP-as-Logo library. */
  avatar_slug: z.string().max(120).nullable().optional(),
});

export type PlayerInput = z.infer<typeof playerInputSchema>;

/**
 * A CSV import row. Identical to a player input plus a free-text `club`
 * column that the server resolves to an existing club or creates.
 */
export const playerImportRowSchema = playerInputSchema.extend({
  club_name: trimmedNullable,
});

export type PlayerImportRow = z.infer<typeof playerImportRowSchema>;
