/**
 * Pairing provider contract (Phase 7).
 *
 * The UI never imports a concrete provider and never learns which provider
 * produced a proposal — it only consumes persisted pairings. Providers are
 * resolved server-side from `tournaments.pairing_system`.
 *
 * Current implementation: PlaceholderProvider.
 * Future: DutchSwissProvider, RoundRobinProvider, ManualProvider.
 */

export type PairingSystemId = "dutch_swiss" | "round_robin" | "manual";

/** One enrollable competitor as seen by a pairing provider. */
export interface PairingCandidate {
  player_id: string;
  name: string;
  rating: number;
  seed: number | null;
  /** Points scored so far. Always 0 until standings land in a later phase. */
  score: number;
  /** Player ids already faced in previous rounds. */
  opponents: string[];
  /** Colors played so far, oldest first. */
  colors: Array<"W" | "B">;
  has_received_bye: boolean;
  /**
   * Optional Swiss-engine extras (additive; providers that do not need them
   * ignore them and callers that cannot supply them omit them).
   */
  /** Rounds in which the player floated down. Defaults to none. */
  float_history?: number[];
  /** Withdrawn players are excluded by the engine. Defaults to true. */
  is_active?: boolean;
}

export interface PairingRequest {
  tournament_id: string;
  round_number: number;
  candidates: PairingCandidate[];
  /** Providers may forbid rematches; placeholder ignores this. */
  allow_repeat_opponents: boolean;
  /**
   * Scheduled number of rounds. Required to activate the FIDE last-round
   * absolute criterion C3; providers that do not need it ignore it.
   */
  total_rounds?: number;
}

export interface ProposedPairing {
  board_number: number;
  white_player_id: string;
  black_player_id: string | null;
  is_bye: boolean;
}

/**
 * A rematch the engine could not avoid, with the reason it was forced.
 * Absent (empty) on every well-formed round.
 */
export interface ForcedRepeatPairing {
  white_player_id: string;
  black_player_id: string;
  reason: string;
}

/** Additive provenance about relaxed relative criteria. Never shown to the UI. */
export interface PairingProposalMetadata {
  forced_repeats: ForcedRepeatPairing[];
  /** Boards where FIDE C.11 (three identical colours) had to be relaxed. */
  relaxed_color_constraints: number;
  /**
   * Boards where the absolute colour criterion had to be relaxed because no
   * legal arrangement existed (Phase 16.1.2, ADR-0024).
   */
  colour_relaxations?: number;
  notes: string[];
}

export interface PairingProposal {
  round_number: number;
  pairings: ProposedPairing[];
  bye_player_id: string | null;
  /** Server-side provenance only. Never surfaced to the UI. */
  provider_id: string;
  /** Optional engine diagnostics (Phase 16.1). */
  metadata?: PairingProposalMetadata;
}

export interface PairingProvider {
  readonly id: string;
  readonly systems: readonly PairingSystemId[];
  generate(request: PairingRequest): PairingProposal;
}
