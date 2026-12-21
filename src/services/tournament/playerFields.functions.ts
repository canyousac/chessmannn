import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import {
  DEFAULT_TOURNAMENT_PLAYER_FIELDS,
  normalizePlayerFields,
  type TournamentPlayerField,
} from "@/lib/tournaments/player-fields";

const inputSchema = z.object({ tournament_id: z.guid() });

/**
 * Reads the tournament's resolved contextual player fields from the
 * server-authoritative resolver (migration 20260832000000). The client never
 * derives visibility from player rows.
 */
export const getTournamentPlayerFields = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data, context }): Promise<TournamentPlayerField[]> => {
    await authorizeTournamentOperation(context, data.tournament_id, "players.read");
    const { data: fields, error } = await context.supabase.rpc("tournament_player_fields", {
      _tournament_id: data.tournament_id,
    });
    // Additive migration: degrade to the historical default rather than
    // breaking the roster view if it has not been applied yet.
    if (error) return [...DEFAULT_TOURNAMENT_PLAYER_FIELDS];
    return normalizePlayerFields((fields ?? []) as string[]);
  });
