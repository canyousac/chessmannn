// Server-only public event loader shared by the public event page and Square AI,
// so both apply the same anon RLS, visibility and draft rules.

import { createClient } from "@supabase/supabase-js";
import { getPublicSupabaseServerConfig } from "@/integrations/supabase/config";
import { fetchVisibilityState } from "@/services/public/visibility";
import type {
  EventRecord,
  PublicEventResult,
  PublicEventSection,
  PublicEventSnapshot,
} from "./events.types";

export class PublicEventNotFound extends Error {
  constructor(slug: string) {
    super(`No public event found for "${slug}".`);
    this.name = "PublicEventNotFound";
  }
}

/** Anonymous, RLS-scoped client. Created per request; key never reaches the browser. */
export function anonClient() {
  const { url, key } = getPublicSupabaseServerConfig();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

const EVENT_PUBLIC_COLUMNS =
  "id, name, slug, description, venue, city, country, start_date, end_date, website, contact_email, status, created_at, updated_at";

/**
 * Public event page snapshot (ADR-0017). One read for the event plus one for
 * its published sections — section standings/pairings stay on the existing
 * `/t/{slug}` surfaces, which are untouched.
 */
export async function loadPublicEventBySlug(slug: string): Promise<PublicEventResult> {
  const data = { slug };
  const supabase = anonClient();

  // Anonymous RLS cannot tell "offline" from "missing"; the narrow
  // visibility function can (migration 20260873000000). When it is not
  // available we simply fall through to the historical behaviour.
  const visibility = await fetchVisibilityState(supabase, "event", data.slug);
  if (visibility === "offline") return { state: "offline" };
  if (visibility === "missing") throw new PublicEventNotFound(data.slug);

  const { data: row, error } = await supabase
    .from("events")
    .select(EVENT_PUBLIC_COLUMNS)
    .eq("slug", data.slug)
    .neq("status", "draft")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new PublicEventNotFound(data.slug);
  const event = row as Omit<EventRecord, "organization_id" | "created_by">;

  const { data: sectionRows, error: sectionError } = await supabase
    .from("tournaments")
    .select(
      "name, slug, status, is_public, num_rounds, current_round, venue, start_date, end_date, tournament_players(count)",
    )
    .eq("event_id", event.id)
    .eq("is_public", true)
    .order("created_at", { ascending: true });
  if (sectionError) throw new Error(sectionError.message);

  const sections: PublicEventSection[] = (sectionRows ?? []).map((s) => {
    const { tournament_players, ...rest } = s as unknown as PublicEventSection & {
      tournament_players: { count: number }[] | null;
    };
    return { ...rest, player_count: tournament_players?.[0]?.count ?? 0 };
  });

  const snapshot: PublicEventSnapshot = {
    event,
    sections,
    fetched_at: new Date().toISOString(),
  };
  return { state: "online", snapshot };
}
