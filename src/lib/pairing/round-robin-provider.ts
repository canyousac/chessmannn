import { roundRobinRound } from "./round-robin/schedule";
import type {
  PairingCandidate,
  PairingProposal,
  PairingProvider,
  PairingRequest,
  ProposedPairing,
} from "./types";

/**
 * FIDE round-robin provider (Phase 11.1).
 *
 * Behavioural parity with the reference implementation's
 * `pairing/round_robin.py`: pairings come from the FIDE Berger tables, odd
 * fields use a virtual bye slot (so the bye rotates), and the tournament order
 * is the enrolment seeding. Rounds beyond one full cycle repeat the cycle with
 * reversed colours (double round robin).
 */
export const RoundRobinProvider: PairingProvider = {
  id: "round_robin",
  systems: ["round_robin"],

  generate(request: PairingRequest): PairingProposal {
    const ordered = orderCandidates(request.candidates);
    const { games, byeIndex } = roundRobinRound(ordered.length, request.round_number);

    const pairings: ProposedPairing[] = games.map((game, index) => ({
      board_number: index + 1,
      white_player_id: ordered[game.white].player_id,
      black_player_id: ordered[game.black].player_id,
      is_bye: false,
    }));

    const byePlayerId = byeIndex === null ? null : ordered[byeIndex].player_id;
    if (byePlayerId) {
      pairings.push({
        board_number: pairings.length + 1,
        white_player_id: byePlayerId,
        black_player_id: null,
        is_bye: true,
      });
    }

    return {
      round_number: request.round_number,
      pairings,
      bye_player_id: byePlayerId,
      provider_id: RoundRobinProvider.id,
    };
  },
};

/** Deterministic tournament order: seed, then rating, then name, then id. */
function orderCandidates(candidates: PairingCandidate[]): PairingCandidate[] {
  return [...candidates].sort(
    (a, b) =>
      (a.seed ?? Number.MAX_SAFE_INTEGER) - (b.seed ?? Number.MAX_SAFE_INTEGER) ||
      b.rating - a.rating ||
      a.name.localeCompare(b.name) ||
      a.player_id.localeCompare(b.player_id),
  );
}
