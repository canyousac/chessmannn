/**
 * Phase 16.1.1 — dev-only tournament simulator.
 *
 * Replays a tournament round by round through the production
 * `DutchSwissProvider`, using the production `buildPairingCandidates` derivation
 * so the engine sees exactly the input it sees in the app (ADR-0002/0003).
 *
 * Nothing here is imported by production code.
 */

import {
  DutchSwissProvider,
  type PairingCandidate,
  type PairingProposal,
} from "../../../src/lib/pairing";
import {
  buildPairingCandidates,
  type HistoryPlayer,
  type HistoryRound,
} from "../../../src/services/round/pairing-history";

export interface SimPlayer extends HistoryPlayer {
  /** Round from which the player is enrolled (late entry). Defaults to 1. */
  entry_round?: number;
  /** Round from which the player is withdrawn (inclusive). */
  withdraw_round?: number;
}

export interface RoundOutcome {
  round: number;
  candidates: PairingCandidate[];
  proposal: PairingProposal;
  elapsedMs: number;
  activeIds: string[];
}

export interface SimulationOptions {
  totalRounds: number;
  /** Deterministic result model; defaults to "white always wins". */
  result?: (white: string, black: string, round: number) => "1-0" | "0-1" | "0.5-0.5";
}

export interface Simulation {
  players: SimPlayer[];
  rounds: RoundOutcome[];
  history: HistoryRound[];
  totalRounds: number;
}

function defaultResult(_w: string, _b: string, round: number) {
  // Alternating deterministic model: keeps score groups from collapsing into a
  // single rating-ordered ladder while staying fully reproducible.
  return round % 3 === 0
    ? ("0.5-0.5" as const)
    : round % 3 === 1
      ? ("1-0" as const)
      : ("0-1" as const);
}

export function simulateTournament(players: SimPlayer[], options: SimulationOptions): Simulation {
  const { totalRounds } = options;
  const result = options.result ?? defaultResult;
  const history: HistoryRound[] = [];
  const rounds: RoundOutcome[] = [];

  for (let round = 1; round <= totalRounds; round++) {
    const field = players.map((p) => ({
      player_id: p.player_id,
      name: p.name,
      rating: p.rating,
      seed: p.seed,
      has_received_bye: p.has_received_bye,
      is_active:
        p.is_active &&
        round >= (p.entry_round ?? 1) &&
        (p.withdraw_round === undefined || round < p.withdraw_round),
    }));

    const candidates = buildPairingCandidates(field, history).filter((c) => c.is_active);
    const started = performance.now();
    const proposal = DutchSwissProvider.generate({
      tournament_id: "validation",
      round_number: round,
      candidates,
      allow_repeat_opponents: false,
      total_rounds: totalRounds,
    });
    const elapsedMs = performance.now() - started;

    rounds.push({
      round,
      candidates,
      proposal,
      elapsedMs,
      activeIds: candidates.map((c) => c.player_id),
    });

    history.push({
      round_number: round,
      pairings: proposal.pairings.map((p) => ({
        white_player_id: p.white_player_id,
        black_player_id: p.black_player_id,
        is_bye: p.is_bye,
        result_code: p.is_bye
          ? "bye"
          : result(p.white_player_id, p.black_player_id as string, round),
      })),
    });
  }

  return { players, rounds, history, totalRounds };
}

/** Deterministic synthetic roster used by the stress tiers. */
export function syntheticRoster(n: number, seedOffset = 0): SimPlayer[] {
  return Array.from({ length: n }, (_, i) => ({
    player_id: `p${String(i + 1).padStart(4, "0")}`,
    name: `Player ${i + 1}`,
    rating: 2500 - ((i * 7 + seedOffset) % 1200),
    seed: i + 1,
    has_received_bye: false,
    is_active: true,
  }));
}
