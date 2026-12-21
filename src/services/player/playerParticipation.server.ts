// Read-only participation lookup for the Players page.
//
// One query for the whole visible page (no N+1): all registrations for the
// requested player ids inside the caller's organization, joined to the
// tournament/event they belong to. Registration numbers are read verbatim
// from the database — nothing is generated or derived here.

import type { SupabaseClient } from "@supabase/supabase-js";

import type { ParticipationEntry } from "@/lib/registration/participation";
import type { RegistrationStatus } from "@/services/registration/registration.types";

const COLUMNS = [
  "id",
  "player_id",
  "registration_number",
  "status",
  "tournament_id",
  "event_id",
  "submitted_at",
  "tournaments(name)",
  "events(name, start_date)",
].join(", ");

interface Row {
  id: string;
  player_id: string | null;
  registration_number: string | null;
  status: RegistrationStatus;
  tournament_id: string | null;
  event_id: string | null;
  submitted_at: string | null;
  tournaments?: { name: string }[] | { name: string } | null;
  events?:
    | { name: string; start_date: string | null }[]
    | { name: string; start_date: string | null }
    | null;
}

function one<T>(value: T[] | T | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

const CHUNK = 200;

export async function fetchPlayerParticipation(
  supabase: SupabaseClient,
  organizationId: string,
  playerIds: readonly string[],
): Promise<ParticipationEntry[]> {
  const unique = [...new Set(playerIds)];
  if (unique.length === 0) return [];

  const entries: ParticipationEntry[] = [];
  for (let i = 0; i < unique.length; i += CHUNK) {
    const slice = unique.slice(i, i + CHUNK);
    const { data, error } = await supabase
      .from("registrations")
      .select(COLUMNS)
      .eq("organization_id", organizationId)
      .in("player_id", slice)
      .order("submitted_at", { ascending: false });
    if (error) throw new Error(error.message);

    for (const row of (data ?? []) as unknown as Row[]) {
      if (!row.player_id) continue;
      const event = one(row.events);
      const tournament = one(row.tournaments);
      const scope: "tournament" | "event" = row.tournament_id ? "tournament" : "event";
      entries.push({
        registration_id: row.id,
        player_id: row.player_id,
        registration_number: row.registration_number ?? null,
        status: row.status,
        scope,
        name: scope === "tournament" ? (tournament?.name ?? null) : (event?.name ?? null),
        date: (scope === "event" ? event?.start_date : null) ?? row.submitted_at ?? null,
      });
    }
  }
  return entries;
}
