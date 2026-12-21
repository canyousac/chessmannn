import type { PairingProposal, PairingProvider, PairingRequest, ProposedPairing } from "./types";

/**
 * Deterministic stand-in used until the Dutch Swiss engine lands.
 *
 * Rules:
 *  - Order candidates by score desc, then rating desc, then seed, then name.
 *  - Odd field: lowest-ordered player who has not yet had a bye takes the bye.
 *  - Remaining players are paired top-down (1v2, 3v4, …).
 *  - Colors alternate by board so the pairing sheet is usable for testing.
 *
 * It intentionally implements no Swiss logic (no float handling, no colour
 * balancing, no rematch avoidance).
 */
export const PlaceholderProvider: PairingProvider = {
  id: "placeholder",
  systems: ["dutch_swiss", "round_robin", "manual"],

  generate(request: PairingRequest): PairingProposal {
    const ordered = [...request.candidates].sort(
      (a, b) =>
        b.score - a.score ||
        b.rating - a.rating ||
        (a.seed ?? Number.MAX_SAFE_INTEGER) - (b.seed ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name),
    );

    let byePlayerId: string | null = null;
    if (ordered.length % 2 === 1) {
      let byeIndex = -1;
      for (let i = ordered.length - 1; i >= 0; i--) {
        if (!ordered[i].has_received_bye) {
          byeIndex = i;
          break;
        }
      }
      if (byeIndex === -1) byeIndex = ordered.length - 1;
      byePlayerId = ordered[byeIndex].player_id;
      ordered.splice(byeIndex, 1);
    }

    const pairings: ProposedPairing[] = [];
    for (let i = 0; i + 1 < ordered.length; i += 2) {
      const board = pairings.length + 1;
      const a = ordered[i].player_id;
      const b = ordered[i + 1].player_id;
      const whiteFirst = board % 2 === 1;
      pairings.push({
        board_number: board,
        white_player_id: whiteFirst ? a : b,
        black_player_id: whiteFirst ? b : a,
        is_bye: false,
      });
    }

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
      provider_id: PlaceholderProvider.id,
    };
  },
};
