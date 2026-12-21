import type { ResultCode, RoundStatus } from "@/services/round/rounds.schema";
import type { StandingsInput } from "@/services/standings/standings.types";
import type { ExtendedTiebreakKey } from "@/services/standings/standings.types";
import {
  collectHistoricalPlayerIds,
  resolveActiveParticipantIds,
} from "@/lib/checkin/participants";
import {
  getPublicPlayerFieldVisibility,
  publicPlayerFields,
  resolveTournamentPlayerFields,
  usesCheckInDisplay,
} from "@/lib/tournaments/player-fields";
import type {
  PublicPairing,
  PublicPlayer,
  PublicRound,
  PublicTournamentFacts,
  RawPublicTournamentData,
} from "./public.types";

/**
 * A round is visible to spectators once it has been published. Pending and
 * unpublished ("paired") rounds are the director's working set and must never
 * leak boards before publication (ADR-0014).
 */
export function isPubliclyVisibleRound(status: string, publishedAt: string | null): boolean {
  if (status === "in_progress" || status === "completed") return true;
  return status === "paired" && !!publishedAt;
}

/** Mirrors the scoring predicate used by the authenticated standings service. */
export function isScoredRound(status: string, publishedAt: string | null): boolean {
  return (
    status === "completed" || status === "in_progress" || (status === "paired" && !!publishedAt)
  );
}

function first<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return (value as T) ?? null;
}

/**
 * Pure projection of raw anon Data API rows into the spectator snapshot.
 * Deterministic and side-effect free so it can be unit tested without a
 * database.
 */
export function buildPublicFacts(raw: RawPublicTournamentData): PublicTournamentFacts {
  const nameById = new Map<string, string>();
  const playerById = new Map<string, (typeof raw.players)[number]>();
  for (const p of raw.players) {
    nameById.set(p.id, p.name);
    playerById.set(p.id, p);
  }

  // Phase 6.0 Sprint 6 — spectators see the same active participant set as the
  // organizer: currently checked-in players plus anyone already present in a
  // generated round (history is never rewritten).
  const activeIds = resolveActiveParticipantIds({
    enrolledPlayerIds: raw.enrollments.map((e) => e.player_id),
    checkedInPlayerIds: raw.checkedInPlayerIds ?? [],
    historicalPlayerIds: collectHistoricalPlayerIds(
      (raw.rounds ?? []).map((r) => ({ pairings: r.pairings ?? [] })),
    ),
    usesCheckIn: Boolean(raw.usesCheckIn),
  });

  // Registration numbers come from the server projection only — never derived
  // from ids, indexes or ordering in the client.
  // ...and only when the tournament's Player display configuration enables the
  // registration number column. Gated once here so every public surface
  // (players, pairings, results, standings, cross table, final results,
  // reports and exports) follows the same authoritative configuration.
  const resolvedFields =
    raw.playerFields ?? resolveTournamentPlayerFields({ explicit: null, formFieldTypes: null });
  const showRegistrationNumber = getPublicPlayerFieldVisibility(resolvedFields).registrationNumber;
  const registrationNumberById = new Map<string, string>();
  for (const row of raw.registrationNumbers ?? []) {
    if (showRegistrationNumber && row.registration_number) {
      registrationNumberById.set(row.player_id, row.registration_number);
    }
  }

  // Check-in columns are opt-in per tournament. When they are not configured,
  // no check-in fact reaches the public projection at all.
  const showCheckIn = usesCheckInDisplay(publicPlayerFields(resolvedFields));
  const checkInById = new Map<
    string,
    { checked_in: boolean | null; checked_in_at: string | null; method: string | null }
  >();
  if (showCheckIn) {
    for (const row of raw.checkInDisplay ?? []) {
      checkInById.set(row.player_id, {
        checked_in: row.checked_in ?? false,
        checked_in_at: row.checked_in_at ?? null,
        method: row.method ?? null,
      });
    }
  }

  const players: PublicPlayer[] = raw.enrollments
    .filter((e) => activeIds.has(e.player_id))
    .map((e) => {
      const p = playerById.get(e.player_id);
      return {
        id: e.player_id,
        name: p?.name ?? "Unknown",
        rating: p?.rating ?? 0,
        federation: p?.federation ?? null,
        club_name: p?.club_name ?? null,
        seed: e.seed ?? null,
        is_active: Boolean(e.is_active),
        registration_number: registrationNumberById.get(e.player_id) ?? null,
        ...(showCheckIn
          ? {
              checked_in: Boolean(checkInById.get(e.player_id)?.checked_in),
              checked_in_at: checkInById.get(e.player_id)?.checked_in_at ?? null,
              check_in_method: checkInById.get(e.player_id)?.method ?? null,
            }
          : {}),
      };
    })
    .sort(
      (a, b) =>
        (a.seed ?? Number.MAX_SAFE_INTEGER) - (b.seed ?? Number.MAX_SAFE_INTEGER) ||
        b.rating - a.rating ||
        a.name.localeCompare(b.name),
    );

  const rounds: PublicRound[] = raw.rounds
    .filter((r) => isPubliclyVisibleRound(r.status, r.published_at))
    .map((r) => {
      const pairings: PublicPairing[] = (r.pairings ?? [])
        .map((p) => {
          const res = first<{ result_code: string; white_score: number | string }>(p.results);
          return {
            board_number: p.board_number,
            white_player_id: p.white_player_id,
            black_player_id: p.black_player_id,
            white_name: p.white_player_id ? (nameById.get(p.white_player_id) ?? null) : null,
            black_name: p.black_player_id ? (nameById.get(p.black_player_id) ?? null) : null,
            white_registration_number: p.white_player_id
              ? (registrationNumberById.get(p.white_player_id) ?? null)
              : null,
            black_registration_number: p.black_player_id
              ? (registrationNumberById.get(p.black_player_id) ?? null)
              : null,
            is_bye: Boolean(p.is_bye),
            // Automatic BYEs carry no results row; expose them as the bye result.
            result_code: (res?.result_code as ResultCode | undefined) ?? (p.is_bye ? "bye" : null),
            white_score: res ? Number(res.white_score) : p.is_bye ? 1 : null,
          };
        })
        .sort((a, b) => a.board_number - b.board_number);

      return {
        round_number: r.round_number,
        status: r.status as RoundStatus,
        published_at: r.published_at,
        completed_at: r.completed_at,
        is_scored: isScoredRound(r.status, r.published_at),
        pairings,
      };
    })
    .sort((a, b) => a.round_number - b.round_number);

  return {
    tournament: {
      // Public meta never carries organizer-only attributes (gender, dob,
      // external id) even when the organizer enabled them.
      player_fields: publicPlayerFields(resolvedFields),
      id: raw.tournament.id,
      name: raw.tournament.name,
      slug: raw.tournament.slug,
      num_rounds: raw.tournament.num_rounds,
      pairing_system: raw.tournament
        .pairing_system as PublicTournamentFacts["tournament"]["pairing_system"],
      status: raw.tournament.status as PublicTournamentFacts["tournament"]["status"],
      current_round: raw.tournament.current_round,
      tiebreak_order: raw.tournament.tiebreak_order ?? [],
      created_at: raw.tournament.created_at,
      updated_at: raw.tournament.updated_at,
      description: raw.tournament.description ?? null,
      event: raw.tournament.event ?? null,
    },
    players,
    rounds,
    fetched_at: raw.fetched_at ?? new Date().toISOString(),
  };
}

/**
 * Adapts a public snapshot to the input contract of the (unchanged) standings
 * and cross-table engines, so spectators see exactly the same derivation as
 * organizers.
 */
export function factsToStandingsInput(
  snapshot: PublicTournamentFacts,
  throughRound?: number,
): StandingsInput {
  return {
    players: snapshot.players.map((p) => ({
      id: p.id,
      name: p.name,
      rating: p.rating,
      is_active: p.is_active,
    })),
    rounds: snapshot.rounds.map((r) => ({
      round_number: r.round_number,
      is_scored: r.is_scored,
      pairings: r.pairings.map((p) => ({
        white_player_id: p.white_player_id,
        black_player_id: p.black_player_id,
        is_bye: p.is_bye,
        result_code: p.result_code,
      })),
    })),
    tiebreakOrder: snapshot.tournament.tiebreak_order as ExtendedTiebreakKey[],
    pairingSystem: snapshot.tournament.pairing_system,
    throughRound,
  };
}
