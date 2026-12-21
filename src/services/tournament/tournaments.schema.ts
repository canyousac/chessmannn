import { z } from "zod";
import { TOURNAMENT_PLAYER_FIELDS } from "@/lib/tournaments/player-fields";
import { TOURNAMENT_MODES } from "@/services/online/online-tournaments.types";

export const pairingSystemSchema = z.enum(["dutch_swiss", "round_robin", "manual"]);

/**
 * Offline (over the board) or online (played on an external provider).
 * Defaults to `offline`, which is exactly what every tournament was before
 * Phase 2 — existing behaviour is preserved for existing users.
 */
export const tournamentModeSchema = z.enum(TOURNAMENT_MODES);
export const tournamentStatusSchema = z.enum([
  "draft",
  "registration",
  "running",
  "finished",
  "archived",
]);

/** Canonical tiebreak keys the app exposes. Stored as text[] in the DB. */
export const TIEBREAK_KEYS = [
  "buchholz",
  "buchholz_cut1",
  "sonneborn_berger",
  "cumulative",
  "direct_encounter",
  "wins",
  "black_games",
] as const;
export type TiebreakKey = (typeof TIEBREAK_KEYS)[number];

export const TIEBREAK_LABELS: Record<TiebreakKey, string> = {
  buchholz: "Buchholz",
  buchholz_cut1: "Buchholz Cut-1",
  sonneborn_berger: "Sonneborn-Berger",
  cumulative: "Cumulative",
  direct_encounter: "Direct Encounter",
  wins: "Number of Wins",
  black_games: "Games with Black",
};

const tiebreakOrderSchema = z.array(z.enum(TIEBREAK_KEYS)).max(TIEBREAK_KEYS.length).default([]);

/**
 * Slugs are the human-readable public identifier (ADR-0004). Lowercase
 * alphanumerics + hyphens; length 3..80. Generated from name if omitted.
 */
export const slugSchema = z
  .string()
  .min(3)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Please use letters, numbers and hyphens only.")
  // Reserved for the read-only onboarding demo tournament.
  .refine((s) => s !== "chessmanager-demo", "This link is reserved. Please choose another.");

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

const optionalDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .nullable()
  .optional()
  .or(z.literal("").transform(() => null));

/** Section link + per-section overrides of inherited event info (Phase 13). */
const eventFields = {
  event_id: z.guid().nullable().optional(),
  venue: z.string().max(300).nullable().optional(),
  venue_address: z.string().max(500).nullable().optional(),
  venue_maps_url: z.string().max(1000).nullable().optional(),
  start_date: optionalDateField,
  end_date: optionalDateField,
};

/**
 * Short, stable prefix of the human-facing registration number (U12-0001).
 * Stored once; the database locks it after the first number is issued.
 */
export const registrationCodeSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z0-9]{2,10}$/.test(v), {
    message: "Use 2–10 letters or numbers, for example U12.",
  });

/**
 * Player display configuration (ADR-0032 / migration 20260833000000). One
 * authoritative tournament-scoped list; `null` keeps the resolver fallback.
 */
export const playerFieldsSchema = z
  .array(z.enum(TOURNAMENT_PLAYER_FIELDS))
  .max(TOURNAMENT_PLAYER_FIELDS.length)
  .nullable();

export const tournamentInputSchema = z.object({
  ...eventFields,
  name: z
    .string()
    .min(1, "Please enter a tournament name.")
    .max(200, "Please use no more than 200 characters."),
  slug: slugSchema.optional(),
  registration_code: registrationCodeSchema.optional(),
  num_rounds: z.coerce.number().int().min(1).max(50),
  pairing_system: pairingSystemSchema.default("dutch_swiss"),
  mode: tournamentModeSchema.default("offline"),
  tiebreak_order: tiebreakOrderSchema,
  // New tournaments are published by default; the form always sends a value.
  is_public: z.boolean().default(true),
  player_fields: playerFieldsSchema.optional(),
});

export type TournamentInput = z.infer<typeof tournamentInputSchema>;

export const tournamentSettingsSchema = z.object({
  id: z.guid(),
  patch: z
    .object({
      ...eventFields,
      name: z
        .string()
        .min(1, "Please enter a tournament name.")
        .max(200, "Please use no more than 200 characters."),
      slug: slugSchema,
      registration_code: registrationCodeSchema,
      num_rounds: z.coerce.number().int().min(1).max(50),
      pairing_system: pairingSystemSchema,
      mode: tournamentModeSchema,
      tiebreak_order: tiebreakOrderSchema,
      is_public: z.boolean(),
      player_fields: playerFieldsSchema,
      status: tournamentStatusSchema,
    })
    .partial(),
});

/** Allowed forward status transitions. Backward moves permitted only draft<->registration. */
const STATUS_ORDER: Record<string, number> = {
  draft: 0,
  registration: 1,
  running: 2,
  finished: 3,
  archived: 4,
};

export function isValidStatusTransition(from: string, to: string): boolean {
  if (from === to) return true;
  // Archive / restore are explicit organizer actions outside the automatic
  // lifecycle ladder: any lifecycle state can be archived, and an archived
  // tournament can be restored to the state its facts derive. The automatic
  // lifecycle itself never produces "archived" (see lifecycle.ts), and the
  // ladder rules below remain unchanged for every other transition.
  const a = STATUS_ORDER[from];
  const b = STATUS_ORDER[to];
  if (a == null || b == null) return false;
  if (to === "archived") return true;
  if (from === "archived") return true;
  if (from === "draft" && to === "registration") return true;
  if (from === "registration" && to === "draft") return true;
  return b === a + 1;
}

/** Input for the tournament archive/restore organizer actions. */
export const tournamentIdSchema = z.object({ id: z.guid() });

/**
 * Browser/search input for `listTournaments`. Server-side filtering: `search`
 * matches name or slug (ILIKE); `status` pins one lifecycle state; archived
 * rows are excluded unless `includeArchived` is set. Omitting the input
 * entirely keeps the legacy "all tournaments" behaviour.
 */
export const searchTournamentsSchema = z
  .object({
    search: z.string().max(200).optional(),
    status: tournamentStatusSchema.optional(),
    includeArchived: z.boolean().default(false),
    /** Also return tournaments reached through Arbiter grants in other organizations. */
    includeAssigned: z.boolean().default(false),
  })
  .optional();
