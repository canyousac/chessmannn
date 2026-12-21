import { createServerFn } from "@tanstack/react-start";
import { publicSlugSchema } from "@/services/public/public.schema";
import { anonClient, loadPublicPlayoff } from "./publicPlayoff.repo";
import type { PlayoffBundle } from "./playoffs.types";

/**
 * Read-only playoff bracket for spectators. Returns null when the tournament
 * has no playoff, so the public page simply hides the tab (ADR-0018).
 */
export const getPublicPlayoff = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => publicSlugSchema.parse(data))
  .handler(async ({ data }): Promise<PlayoffBundle | null> => {
    return loadPublicPlayoff(anonClient(), data.slug);
  });
