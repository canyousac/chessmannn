// Online Tournaments, Phase 5 — service-role writes for lobby participation.
//
// Participation is a fact about Lichess, so a browser may never write it: the
// table has no insert/update policy and every write goes through this module
// with the service role, only after the provider has been asked.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { serverError } from "@/lib/server-error";
import { getServiceRoleKey } from "@/integrations/supabase/client.server";
import type { JoinFailureReason, LobbyFormat, ParticipantState } from "@/lib/online/participation";

function adminClient(): SupabaseClient {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const serviceRoleKey = getServiceRoleKey();
  if (!url || !serviceRoleKey) {
    throw serverError("Online tournaments are not configured on this server.", 503);
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface SaveParticipationInput {
  tournamentId: string;
  profileId: string;
  externalTournamentId: string;
  format: LobbyFormat;
  state: ParticipantState;
  failureReason?: JoinFailureReason | null;
  /** True only when the state was confirmed against Lichess. */
  verified?: boolean;
}

/**
 * One row per (tournament, player). A repeated attempt updates it — it never
 * stacks, so a double click cannot produce two participation records.
 */
export async function saveParticipation(input: SaveParticipationInput): Promise<void> {
  const supabase = adminClient();
  const now = new Date().toISOString();
  const { error } = await supabase.from("online_tournament_participants").upsert(
    {
      tournament_id: input.tournamentId,
      profile_id: input.profileId,
      provider: "lichess",
      external_tournament_id: input.externalTournamentId,
      external_format: input.format,
      state: input.state,
      failure_reason: input.failureReason ?? null,
      ...(input.verified ? { last_verified_at: now } : {}),
      updated_at: now,
    },
    { onConflict: "tournament_id,profile_id" },
  );
  if (error) throw serverError("We couldn't save your tournament status.", 503);
}
