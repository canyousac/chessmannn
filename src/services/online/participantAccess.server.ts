/**
 * Tournament participant access — service-role writes.
 *
 * A participant link is the ONLY way a player from another academy can read
 * an organizer's private tournament. Because of that it is written exclusively
 * here, with the service role, after the caller has been authorized as
 * organizer/staff by the server function that calls in. The table carries no
 * insert/update/delete grant for `authenticated`, so a browser can never
 * create, edit or re-activate a link for itself.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { serverError } from "@/lib/server-error";
import { getServiceRoleKey } from "@/integrations/supabase/client.server";

export type ParticipantAccessSource = "registration" | "invite";
export type ParticipantAccessStatus = "active" | "revoked";

export interface ParticipantAccessRow {
  tournament_id: string;
  profile_id: string;
  source: ParticipantAccessSource;
  status: ParticipantAccessStatus;
  registration_id: string | null;
  tournament_player_id: string | null;
  created_at: string;
  updated_at: string;
}

function adminClient(): SupabaseClient {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const serviceRoleKey = getServiceRoleKey();
  if (!url || !serviceRoleKey) {
    throw serverError("Tournament access is not configured on this server.", 503);
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface GrantParticipantAccessInput {
  tournamentId: string;
  profileId: string;
  grantedBy: string;
  source?: ParticipantAccessSource;
  registrationId?: string | null;
  tournamentPlayerId?: string | null;
}

/**
 * One link per (tournament, player). Re-granting an existing link reactivates
 * it instead of stacking a second row, so the unique constraint holds and a
 * repeated invite is harmless.
 */
export async function grantParticipantAccess(input: GrantParticipantAccessInput): Promise<void> {
  const supabase = adminClient();
  const now = new Date().toISOString();
  const { error } = await supabase.from("tournament_participants").upsert(
    {
      tournament_id: input.tournamentId,
      profile_id: input.profileId,
      source: input.source ?? "invite",
      status: "active",
      registration_id: input.registrationId ?? null,
      tournament_player_id: input.tournamentPlayerId ?? null,
      granted_by: input.grantedBy,
      updated_at: now,
    },
    { onConflict: "tournament_id,profile_id" },
  );
  if (error) throw serverError("We couldn't give this player access.", 503);
}

/** Revocation keeps the row (audit) and flips it to `revoked`. */
export async function revokeParticipantAccess(
  tournamentId: string,
  profileId: string,
): Promise<void> {
  const supabase = adminClient();
  const { error } = await supabase
    .from("tournament_participants")
    .update({ status: "revoked", updated_at: new Date().toISOString() })
    .eq("tournament_id", tournamentId)
    .eq("profile_id", profileId);
  if (error) throw serverError("We couldn't remove this player's access.", 503);
}

/** Resolves a sign-in identity (username or email) to a profile id. */
export async function findProfileByIdentity(identity: string): Promise<string | null> {
  const value = identity.trim();
  if (!value) return null;
  const supabase = adminClient();
  if (value.includes("@")) {
    const { data } = await supabase
      .schema("auth")
      .from("users")
      .select("id")
      .ilike("email", value)
      .maybeSingle();
    return (data as { id: string } | null)?.id ?? null;
  }
  const { data } = await supabase
    .from("profiles")
    .select("id")
    .ilike("username", value)
    .maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}
