import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authorizeTournamentOperation } from "@/services/academy/operation-guard";
import type { PublicTournamentSnapshot, RawPublicTournamentRow } from "./public.types";

/**
 * Organizer Standings tab: the same Results snapshot the public page renders,
 * read with the signed-in organizer's session and existing standings.read
 * authorization. No new scoring — the shared builder runs the same engines.
 */
export const getOrganizerResultsSnapshot = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ tournament_id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }): Promise<PublicTournamentSnapshot> => {
    await authorizeTournamentOperation(context, data.tournament_id, "standings.read");
    const supabase = context.supabase;
    const { data: tRow, error } = await supabase
      .from("tournaments")
      .select(
        "id, name, slug, num_rounds, pairing_system, status, current_round, tiebreak_order, created_at, updated_at, is_public, event_id",
      )
      .eq("id", data.tournament_id)
      .single();
    if (error) throw new Error(error.message);
    const tournament = tRow as unknown as RawPublicTournamentRow;
    let eventContext: { name: string; slug: string; description: string | null } | null = null;
    if (tournament.event_id) {
      const { data: eventRow } = await supabase
        .from("events")
        .select("name, slug, description")
        .eq("id", tournament.event_id)
        .maybeSingle();
      eventContext = eventRow as typeof eventContext;
    }
    const { buildTournamentSnapshot } = await import("./snapshot.server");
    return buildTournamentSnapshot(supabase, tournament, eventContext);
  });
