/**
 * Online Tournaments, Phase 5 — server-side role separation.
 *
 * One question, answered by the database and never by the browser: may this
 * authenticated caller MANAGE this tournament (organizer / staff / orbiter),
 * as opposed to merely read it (public tournament, or participant link)?
 *
 * Organizer provisioning (authorize tournament creation, create on Lichess,
 * unlink, readiness) is gated on this. Participant capabilities — connect a
 * Lichess account, ask for participation permission, join, withdraw — are NOT:
 * they operate on the caller's own profile and their own Lichess token only.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export async function callerCanManageTournament(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<boolean> {
  const { data } = await supabase.rpc("can_write_tournament", { _tournament_id: tournamentId });
  return data === true;
}
