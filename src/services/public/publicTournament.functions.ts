import { createServerFn } from "@tanstack/react-start";
import { publicSlugSchema } from "./public.schema";
import { loadPublicTournamentBySlug } from "./loadPublicTournament.server";
import type { PublicTournamentResult } from "./public.types";

/**
 * Single read-through snapshot powering every public surface (overview,
 * pairings, results, standings, cross table, reports and exports). One server
 * call per view avoids the N-request fan-out a per-tab design would cause
 * (ADR-0014).
 */
export const getPublicTournamentSnapshot = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => publicSlugSchema.parse(data))
  .handler(async ({ data }): Promise<PublicTournamentResult> =>
    loadPublicTournamentBySlug(data.slug),
  );
