import type { PairingSystem, TournamentStatus } from "@/services/tournament/tournaments.functions";
import type { ResultCode, RoundStatus } from "@/services/round/rounds.schema";
import type { CrossTable } from "@/services/crosstable/crossTable.functions";
import type { ExtendedTiebreakKey, StandingsRow } from "@/services/standings/standings.types";

/**
 * Read-only projection of a tournament for anonymous spectators (ADR-0014).
 *
 * Everything here is safe to hand to an unauthenticated browser: no PII
 * (no email/phone/dob), no organization or owner identifiers, no
 * administrative fields.
 */
export interface PublicTournamentMeta {
  id: string;
  name: string;
  slug: string;
  num_rounds: number;
  pairing_system: PairingSystem;
  status: TournamentStatus;
  current_round: number;
  tiebreak_order: string[];
  /**
   * Contextual player attributes this tournament actually uses, resolved by
   * public.tournament_player_fields. Drives which columns public player
   * tables/reports render (never inferred from player values).
   */
  player_fields: string[];
  created_at: string;
  updated_at: string;
  /** Inherited event description; omitted when the tournament is standalone. */
  description?: string | null;
  /** Public parent context, present only for sections of a publicly reachable event. */
  event?: { name: string; slug: string } | null;
}

export interface PublicPlayer {
  id: string;
  name: string;
  rating: number;
  federation: string | null;
  /** Club name; only rendered when the Club column is configured. */
  club_name: string | null;
  seed: number | null;
  is_active: boolean;
  /**
   * Tournament-scoped registration number (e.g. "U12-0004), a public
   * identifier used to disambiguate duplicate player names. Null for players
   * enrolled directly / imported, or registered before numbering existed.
   */
  registration_number: string | null;
  /**
   * Minimal projection of the canonical check-in record, and only when the
   * tournament's Player display configuration enables check-in columns.
   * The keys are absent entirely when check-in columns are not configured.
   */
  checked_in?: boolean;
  checked_in_at?: string | null;
  check_in_method?: string | null;
}

export interface PublicPairing {
  board_number: number;
  white_player_id: string | null;
  black_player_id: string | null;
  white_name: string | null;
  black_name: string | null;
  white_registration_number: string | null;
  black_registration_number: string | null;
  is_bye: boolean;
  result_code: ResultCode | null;
  white_score: number | null;
}

export interface PublicRound {
  round_number: number;
  status: RoundStatus;
  published_at: string | null;
  completed_at: string | null;
  /** True when the round contributes to standings (published or later). */
  is_scored: boolean;
  pairings: PublicPairing[];
}

/**
 * Serializable slice of `StandingsResult`. The engine's internal `stats` map is
 * dropped because a Map cannot cross the server-function boundary.
 */
export interface PublicStandings {
  rows: StandingsRow[];
  tiebreakOrder: ExtendedTiebreakKey[];
  roundsCounted: number;
}

/** Raw, undervied facts: everything the engines need as input. */
export interface PublicTournamentFacts {
  tournament: PublicTournamentMeta;
  players: PublicPlayer[];
  rounds: PublicRound[];
  /** ISO timestamp of the read; used for "last updated" in live views. */
  fetched_at: string;
}

/** Facts plus the two read-derived views (ADR-0003: never persisted). */
export interface PublicTournamentSnapshot extends PublicTournamentFacts {
  standings: PublicStandings;
  crossTable: CrossTable;
}

/** Raw shapes returned by the anon Data API reads, before projection. */
export interface RawPublicTournamentRow {
  id: string;
  name: string;
  slug: string;
  num_rounds: number;
  pairing_system: string;
  status: string;
  current_round: number;
  tiebreak_order: string[] | null;
  created_at: string;
  updated_at: string;
  is_public: boolean;
  event_id?: string | null;
  description?: string | null;
  event?: { name: string; slug: string } | null;
}

export interface RawEnrollmentRow {
  player_id: string;
  seed: number | null;
  is_active: boolean;
}

export interface RawPlayerRow {
  id: string;
  name: string;
  rating: number | null;
  federation: string | null;
  club_name?: string | null;
}

export interface RawRoundRow {
  round_number: number;
  status: string;
  published_at: string | null;
  completed_at: string | null;
  pairings: Array<{
    board_number: number;
    white_player_id: string | null;
    black_player_id: string | null;
    is_bye: boolean;
    results:
      | Array<{ result_code: string; white_score: number | string }>
      | { result_code: string; white_score: number | string }
      | null;
  }> | null;
}

export interface RawPublicTournamentData {
  tournament: RawPublicTournamentRow;
  enrollments: RawEnrollmentRow[];
  players: RawPlayerRow[];
  rounds: RawRoundRow[];
  fetched_at?: string;
  /** Player ids resolved by the check-in pool (see migration 20260827000000). */
  checkedInPlayerIds?: string[];
  /** False when the tournament has no registrations, so check-in cannot gate it. */
  usesCheckIn?: boolean;
  /**
   * player_id -> registration_number pairs resolved by
   * public_tournament_registration_numbers (migration 20260830000000). Only
   * the number is ever projected; no other registration column is exposed.
   */
  registrationNumbers?: Array<{ player_id: string; registration_number: string | null }>;
  /** Resolved contextual player fields (migration 20260832000000). */
  playerFields?: string[] | null;
  /**
   * Minimal check-in projection from public_tournament_checkin_display
   * (migration 20260834000000). Only fetched when the tournament enables at
   * least one check-in display column.
   */
  checkInDisplay?: Array<{
    player_id: string;
    checked_in: boolean | null;
    checked_in_at: string | null;
    method: string | null;
  }> | null;
}

/**
 * Typed result of a public tournament read.
 *
 * `offline` means the slug is valid but the organizer has not published the
 * tournament. Missing/invalid slugs still raise PublicTournamentNotFound.
 */
export type PublicTournamentResult =
  { state: "online"; snapshot: PublicTournamentSnapshot } | { state: "offline" };
