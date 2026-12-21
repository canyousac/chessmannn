/**
 * Reads a tournament the organizer owns (RLS-scoped) and shapes it into the
 * same snapshot the public surfaces use, so interoperability exports reuse
 * the unchanged standings / cross-table engines (ADR-0003, ADR-0026).
 */

import { buildCrossTable } from "@/services/crosstable/crossTable.functions";
import { computeStandings } from "@/services/standings/standings.functions";
import { buildPublicFacts, factsToStandingsInput } from "@/services/public/public.mappers";
import type {
  PublicTournamentSnapshot,
  RawEnrollmentRow,
  RawPlayerRow,
  RawPublicTournamentRow,
  RawRoundRow,
} from "@/services/public/public.types";

const TOURNAMENT_SELECT =
  "id, name, slug, num_rounds, pairing_system, status, current_round, tiebreak_order, created_at, updated_at, is_public";

const ROUND_SELECT =
  "round_number, status, published_at, completed_at, " +
  "pairings(board_number, white_player_id, black_player_id, is_bye, results(result_code, white_score))";

export class InteropTournamentNotFound extends Error {
  constructor(slug: string) {
    super(`No tournament found for "${slug}".`);
    this.name = "InteropTournamentNotFound";
  }
}

/** Minimal structural type so this helper stays testable without the SDK. */
export interface SnapshotClient {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (
        col: string,
        value: unknown,
      ) => {
        maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }>;
        order: (
          col: string,
          opts: { ascending: boolean },
        ) => Promise<{ data: unknown; error: { message: string } | null }>;
        then?: unknown;
      } & Promise<{ data: unknown; error: { message: string } | null }>;
    };
  };
}

export async function loadOrganizerSnapshot(
  supabase: SnapshotClient,
  slug: string,
): Promise<PublicTournamentSnapshot> {
  const tRes = await supabase
    .from("tournaments")
    .select(TOURNAMENT_SELECT)
    .eq("slug", slug)
    .maybeSingle();
  if (tRes.error) throw new Error(tRes.error.message);
  if (!tRes.data) throw new InteropTournamentNotFound(slug);
  const tournament = tRes.data as RawPublicTournamentRow;

  const [enrollmentsRes, playersRes, roundsRes] = await Promise.all([
    supabase
      .from("tournament_players")
      .select("player_id, seed, is_active")
      .eq("tournament_id", tournament.id),
    supabase
      .from("tournament_players")
      .select("players(id, name, rating, federation)")
      .eq("tournament_id", tournament.id),
    supabase
      .from("rounds")
      .select(ROUND_SELECT)
      .eq("tournament_id", tournament.id)
      .order("round_number", { ascending: true }),
  ]);
  if (enrollmentsRes.error) throw new Error(enrollmentsRes.error.message);
  if (playersRes.error) throw new Error(playersRes.error.message);
  if (roundsRes.error) throw new Error(roundsRes.error.message);

  const players: RawPlayerRow[] = (
    (playersRes.data ?? []) as Array<{ players: RawPlayerRow | null }>
  )
    .map((row) => row.players)
    .filter((p): p is RawPlayerRow => Boolean(p));

  const facts = buildPublicFacts({
    tournament,
    enrollments: (enrollmentsRes.data ?? []) as unknown as RawEnrollmentRow[],
    players,
    rounds: (roundsRes.data ?? []) as unknown as RawRoundRow[],
    fetched_at: new Date().toISOString(),
  });

  const standingsInput = factsToStandingsInput(facts);
  const standings = computeStandings(standingsInput);
  const crossTable = buildCrossTable({ ...standingsInput, tiebreakOrder: [] });

  return {
    ...facts,
    standings: {
      rows: standings.rows,
      tiebreakOrder: standings.tiebreakOrder,
      roundsCounted: standings.roundsCounted,
    },
    crossTable,
  };
}
