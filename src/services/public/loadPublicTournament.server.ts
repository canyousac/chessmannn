// Server-only public tournament loader shared by the public pages
// (getPublicTournamentSnapshot) and ChessManager AI tools, so both apply the
// same anon RLS, visibility and snapshot rules.

import { createClient } from "@supabase/supabase-js";
import { getPublicSupabaseServerConfig } from "@/integrations/supabase/config";
import { fetchVisibilityState } from "./visibility";
import { demoSnapshot, isDemoTournamentSlug } from "@/lib/onboarding/demo-tournament";
import { buildTournamentSnapshot } from "./snapshot.server";
import type { PublicTournamentResult, RawPublicTournamentRow } from "./public.types";

export class PublicTournamentNotFound extends Error {
  constructor(slug: string) {
    super(`No public tournament found for "${slug}".`);
    this.name = "PublicTournamentNotFound";
  }
}

/** Anonymous, RLS-scoped client created per request. */
export function publicAnonClient() {
  const { url, key } = getPublicSupabaseServerConfig();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function loadPublicTournamentBySlug(slug: string): Promise<PublicTournamentResult> {
  // Onboarding demo: deterministic in-memory snapshot, never a database read.
  if (isDemoTournamentSlug(slug)) return { state: "online", snapshot: demoSnapshot() };
  const supabase = publicAnonClient();

  // Resolve visibility first (migration 20260873000000): an offline
  // tournament stops here, before any player, round or result read.
  const visibility = await fetchVisibilityState(supabase, "tournament", slug);
  if (visibility === "offline") return { state: "offline" };
  if (visibility === "missing") throw new PublicTournamentNotFound(slug);

  const { data: tRow, error: tErr } = await supabase
    .from("tournaments")
    .select(
      "id, name, slug, num_rounds, pairing_system, status, current_round, tiebreak_order, created_at, updated_at, is_public, event_id",
    )
    .eq("slug", slug)
    .eq("is_public", true)
    .maybeSingle();
  if (tErr) throw new Error(tErr.message);
  if (!tRow) throw new PublicTournamentNotFound(slug);
  const tournament = tRow as RawPublicTournamentRow;

  let eventContext: { name: string; slug: string; description: string | null } | null = null;
  if (tournament.event_id) {
    const { data: eventRow } = await supabase
      .from("events")
      .select("name, slug, description")
      .eq("id", tournament.event_id)
      .neq("status", "draft")
      .maybeSingle();
    eventContext = eventRow ?? null;
  }

  const snapshot = await buildTournamentSnapshot(supabase, tournament, eventContext);
  return { state: "online", snapshot };
}

/**
 * Resolve a public tournament by id (the AI's trusted page context) and then
 * load it through exactly the same slug path the public page uses.
 */
export async function loadPublicTournamentById(id: string): Promise<PublicTournamentResult> {
  const supabase = publicAnonClient();
  const { data, error } = await supabase
    .from("tournaments")
    .select("slug")
    .eq("id", id)
    .eq("is_public", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const slug = (data as { slug?: string } | null)?.slug;
  if (!slug) return { state: "offline" };
  return loadPublicTournamentBySlug(slug);
}
