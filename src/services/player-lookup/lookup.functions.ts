import { createServerFn } from "@tanstack/react-start";
import { getRequestIP } from "@tanstack/react-start/server";
import { z } from "zod";
import { IDENTIFIER_PROVIDERS, type PlayerLookupResponse } from "@/lib/player-lookup/types";

const inputSchema = z.object({
  provider: z.enum(IDENTIFIER_PROVIDERS),
  query: z.string().trim().min(1).max(80),
});

/**
 * Public lookup (used on public registration forms too). Reads only public,
 * published rating-list data through the anonymous RLS-scoped client.
 */
export const lookupPlayerIdentifier = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data }): Promise<PlayerLookupResponse> => {
    const { adapterFor, rateLimited } = await import("./lookup.server");
    let ip = "unknown";
    try {
      ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    } catch {
      // No request context (tests); fall back to a shared bucket.
    }
    if (rateLimited(ip)) {
      return { status: "rate_limited", message: "Too many lookups. Wait a moment and retry." };
    }
    const { publicAnonClient } = await import("@/services/public/loadPublicTournament.server");
    return adapterFor(data.provider, publicAnonClient()).search(data.query);
  });
