import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  buildPlayoffBundle,
  type PlayerInfo,
  type RawPlayoffPlayerRow,
  type RawPlayoffRoundRow,
  type RawPlayoffRow,
} from "./playoffs.mappers";
import { loadMatchRows, PLAYOFF_SELECT } from "./playoffs.repo";
import type { PlayoffBundle } from "./playoffs.types";

/**
 * Public (anonymous) playoff read helpers. Player names come from the
 * `public_tournament_players` SECURITY DEFINER function — the `players` table
 * itself is not readable by `anon` (ADR-0018, ADR-0014).
 */

export function anonClient(): SupabaseClient {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function publicPlayerInfo(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<Map<string, PlayerInfo>> {
  const { data, error } = await supabase.rpc("public_tournament_players", {
    _tournament_id: tournamentId,
  });
  if (error) throw new Error(error.message);
  const map = new Map<string, PlayerInfo>();
  for (const row of (data ?? []) as { id: string; name: string; rating: number | null }[]) {
    map.set(row.id, { name: row.name, rating: row.rating ?? 0 });
  }
  return map;
}

/** Returns the playoff bundle for a public tournament slug, or null. */
export async function loadPublicPlayoff(
  supabase: SupabaseClient,
  slug: string,
): Promise<PlayoffBundle | null> {
  const { data: tRow, error: tErr } = await supabase
    .from("tournaments")
    .select("id")
    .eq("slug", slug)
    .eq("is_public", true)
    .maybeSingle();
  if (tErr) throw new Error(tErr.message);
  if (!tRow) return null;
  const tournamentId = (tRow as { id: string }).id;

  const { data: pRow, error: pErr } = await supabase
    .from("playoffs")
    .select(PLAYOFF_SELECT)
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (pErr) throw new Error(pErr.message);
  if (!pRow) return null;
  const playoff = pRow as unknown as RawPlayoffRow;

  const [playersRes, roundsRes, playerInfo] = await Promise.all([
    supabase
      .from("playoff_players")
      .select("id, player_id, seed, tournament_score")
      .eq("playoff_id", playoff.id),
    supabase
      .from("playoff_rounds")
      .select("id, round_number, label")
      .eq("playoff_id", playoff.id)
      .order("round_number", { ascending: true }),
    publicPlayerInfo(supabase, tournamentId),
  ]);
  if (playersRes.error) throw new Error(playersRes.error.message);
  if (roundsRes.error) throw new Error(roundsRes.error.message);

  const rounds = (roundsRes.data ?? []) as unknown as RawPlayoffRoundRow[];
  const matches = await loadMatchRows(
    supabase,
    rounds.map((r) => r.id),
  );

  return buildPlayoffBundle({
    playoff,
    players: (playersRes.data ?? []) as unknown as RawPlayoffPlayerRow[],
    rounds,
    matches,
    playerInfo,
  });
}
