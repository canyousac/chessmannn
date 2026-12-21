import type { SupabaseClient } from "@supabase/supabase-js";
import { buildCrossTable } from "@/services/crosstable/crossTable.functions";
import { computeStandings } from "@/services/standings/standings.functions";
import { buildPublicFacts, factsToStandingsInput } from "./public.mappers";
import { publicPlayerFields, usesCheckInDisplay } from "@/lib/tournaments/player-fields";
import type {
  PublicTournamentSnapshot,
  RawEnrollmentRow,
  RawPlayerRow,
  RawPublicTournamentRow,
  RawRoundRow,
} from "./public.types";

const ROUND_SELECT =
  "round_number, status, published_at, completed_at, " +
  "pairings(board_number, white_player_id, black_player_id, is_bye, results(result_code, white_score))";

/**
 * Shared snapshot builder: the one source of truth for the Results view.
 * The caller supplies the Supabase client (anon for spectators, the signed-in
 * organizer's client for the dashboard) so RLS applies unchanged.
 */
export async function buildTournamentSnapshot(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any, any, any>,
  tournament: RawPublicTournamentRow,
  eventContext: { name: string; slug: string; description: string | null } | null,
): Promise<PublicTournamentSnapshot> {
  const [
    enrollmentsRes,
    playersRes,
    roundsRes,
    checkedInRes,
    registrationCountRes,
    registrationNumbersRes,
    playerFieldsRes,
  ] = await Promise.all([
    supabase
      .from("tournament_players")
      .select("player_id, seed, is_active")
      .eq("tournament_id", tournament.id),
    supabase.rpc("public_tournament_players", { _tournament_id: tournament.id }),
    supabase
      .from("rounds")
      .select(ROUND_SELECT)
      .eq("tournament_id", tournament.id)
      .order("round_number", { ascending: true }),
    // Phase 6.0 Sprint 6 — active participant boundary for spectators. Both
    // RPCs are narrow SECURITY DEFINER reads returning ids/counts only; no
    // registration, payment or contact data is exposed.
    supabase.rpc("public_tournament_checked_in_players", { _tournament_id: tournament.id }),
    supabase.rpc("public_tournament_registration_count", { _tournament_id: tournament.id }),
    // Migration 20260830000000 — projects player_id -> registration_number
    // only. No PII, payment, answer or token data is returned.
    supabase.rpc("public_tournament_registration_numbers", {
      _tournament_id: tournament.id,
    }),
    // Migration 20260832000000 — resolved contextual player fields. Returns a
    // text[] of configuration only; no player or registration data.
    supabase.rpc("tournament_player_fields", { _tournament_id: tournament.id }),
  ]);

  if (enrollmentsRes.error) throw new Error(enrollmentsRes.error.message);
  if (roundsRes.error) throw new Error(roundsRes.error.message);
  // The player-name RPC is additive (migration 0012). Degrade to anonymous
  // placeholders rather than breaking the whole public view if it is absent.
  const playerRows: RawPlayerRow[] = playersRes.error
    ? []
    : ((playersRes.data ?? []) as RawPlayerRow[]);

  // Additive migration; if it is not applied yet, degrade to the enrolment
  // pool rather than breaking the whole public view.
  const registrationCount = registrationCountRes.error ? 0 : Number(registrationCountRes.data ?? 0);
  const checkedInPlayerIds = checkedInRes.error
    ? []
    : ((checkedInRes.data ?? []) as { player_id: string }[]).map((r) => r.player_id);

  // Additive migration; degrade to "no numbers" rather than failing the view.
  const registrationNumbers = registrationNumbersRes.error
    ? []
    : ((registrationNumbersRes.data ?? []) as {
        player_id: string;
        registration_number: string | null;
      }[]);

  const resolvedPlayerFields = playerFieldsRes.error
    ? null
    : ((playerFieldsRes.data ?? []) as string[]);

  // Only read the canonical check-in record when this tournament's Player
  // display configuration enables at least one check-in column. The RPC
  // projects status/time/method only — no PII, payment or token data.
  let checkInDisplay: {
    player_id: string;
    checked_in: boolean | null;
    checked_in_at: string | null;
    method: string | null;
  }[] = [];
  if (usesCheckInDisplay(publicPlayerFields(resolvedPlayerFields ?? []))) {
    const res = await supabase.rpc("public_tournament_checkin_display", {
      _tournament_id: tournament.id,
    });
    if (!res.error) checkInDisplay = (res.data ?? []) as typeof checkInDisplay;
  }

  const facts = buildPublicFacts({
    tournament: {
      ...tournament,
      description: eventContext?.description ?? null,
      event: eventContext ? { name: eventContext.name, slug: eventContext.slug } : null,
    },
    enrollments: (enrollmentsRes.data ?? []) as unknown as RawEnrollmentRow[],
    players: playerRows,
    rounds: (roundsRes.data ?? []) as unknown as RawRoundRow[],
    fetched_at: new Date().toISOString(),
    checkedInPlayerIds,
    registrationNumbers,
    // Additive migration; degrade to the historical default rather than
    // failing the whole public view.
    playerFields: resolvedPlayerFields,
    checkInDisplay,
    usesCheckIn: !checkedInRes.error && !registrationCountRes.error && registrationCount > 0,
  });

  // Derived on read with the unchanged engines (ADR-0003 / ADR-0013).
  const standings = computeStandings(factsToStandingsInput(facts));
  const crossTable = buildCrossTable({ ...factsToStandingsInput(facts), tiebreakOrder: [] });

  const snapshot: PublicTournamentSnapshot = {
    ...facts,
    standings: {
      rows: standings.rows,
      tiebreakOrder: standings.tiebreakOrder,
      roundsCounted: standings.roundsCounted,
    },
    crossTable,
  };
  return snapshot;
}
