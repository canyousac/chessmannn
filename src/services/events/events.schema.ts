import { z } from "zod";
import { slugSchema, slugify } from "@/services/tournament/tournaments.schema";

export { slugify };

export const eventStatusSchema = z.enum(["draft", "published", "running", "completed", "archived"]);

const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => (v.trim() === "" ? null : v.trim()))
    .nullable()
    .optional();

const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .nullable()
  .optional()
  .or(z.literal("").transform(() => null));

export const eventInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    slug: slugSchema.optional(),
    description: optionalText(4000),
    venue: optionalText(300),
    venue_address: optionalText(500),
    venue_maps_url: optionalText(1000),
    city: optionalText(120),
    country: optionalText(120),
    start_date: optionalDate,
    end_date: optionalDate,
    website: optionalText(500),
    contact_email: z
      .string()
      .max(320)
      .email("Enter a valid email")
      .nullable()
      .optional()
      .or(z.literal("").transform(() => null)),
    status: eventStatusSchema.default("draft"),
  })
  .refine((v) => !v.start_date || !v.end_date || v.end_date >= v.start_date, {
    message: "End date must be on or after the start date",
    path: ["end_date"],
  });

export type EventInput = z.infer<typeof eventInputSchema>;

export const eventIdSchema = z.object({ id: z.guid() });

/** Restore input; `status` is only used for legacy archived events (see archive/filter). */
export const eventRestoreSchema = z.object({
  id: z.guid(),
  status: z.enum(["draft", "published", "completed"]).optional(),
});

/**
 * Permanent cascade deletion carries the exact word the organizer typed in the
 * destructive confirmation; the server validates it and never trusts the UI.
 */
export const eventPermanentDeleteSchema = z.object({
  id: z.guid(),
  confirmation: z.string(),
});

export const updateEventSchema = z.object({
  id: z.guid(),
  patch: z
    .object({
      name: z.string().min(1).max(200),
      slug: slugSchema,
      description: optionalText(4000),
      venue: optionalText(300),
      venue_address: optionalText(500),
      venue_maps_url: optionalText(1000),
      city: optionalText(120),
      country: optionalText(120),
      start_date: optionalDate,
      end_date: optionalDate,
      website: optionalText(500),
      contact_email: z.string().max(320).nullable().optional(),
      status: eventStatusSchema,
    })
    .partial(),
});

export const duplicateEventSchema = z.object({
  id: z.guid(),
  name: z.string().min(1).max(200).optional(),
  /** Copy the section tournaments as empty drafts too. */
  include_sections: z.boolean().default(false),
});

export const searchEventsSchema = z
  .object({
    search: z.string().max(200).optional(),
    status: eventStatusSchema.optional(),
    includeArchived: z.boolean().default(false),
    /** Also return events reached through Arbiter event grants in other organizations. */
    includeAssigned: z.boolean().default(false),
  })
  .optional();

export const attachTournamentSchema = z.object({
  event_id: z.guid(),
  tournament_id: z.guid(),
});

export const detachTournamentSchema = z.object({ tournament_id: z.guid() });

/** Shared registration: one player selection applied to many sections at once. */
export const eventRegistrationSchema = z.object({
  event_id: z.guid(),
  player_ids: z.array(z.guid()).min(1).max(2000),
  tournament_ids: z.array(z.guid()).min(1).max(50),
});

export const publicEventSlugSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid event slug"),
});
