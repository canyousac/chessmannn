import { createDutchSwissPairings } from "./dutch/engine";
import { toEnginePlayer } from "./dutch/types";
import type { PairingProposal, PairingProvider, PairingRequest, ProposedPairing } from "./types";

/**
 * FIDE Dutch Swiss provider (Phase 8).
 *
 * The engine lives in `./dutch/*` as independently testable modules. This file
 * only adapts the provider DTOs to the engine's working representation and
 * numbers the boards; the UI remains unaware of which provider ran.
 */
export const DutchSwissProvider: PairingProvider = {
  id: "dutch_swiss",
  systems: ["dutch_swiss"],

  generate(request: PairingRequest): PairingProposal {
    const players = request.candidates.map(toEnginePlayer);
    const {
      pairings: enginePairings,
      byePlayer,
      forcedRepeats,
      relaxedColorConstraints,
      colourRelaxations,
    } = createDutchSwissPairings(players, request.round_number, {
      totalRounds: request.total_rounds ?? 0,
    });

    const pairings: ProposedPairing[] = enginePairings.map(([white, black], index) => ({
      board_number: index + 1,
      white_player_id: white.id,
      black_player_id: black.id,
      is_bye: false,
    }));

    if (byePlayer) {
      pairings.push({
        board_number: pairings.length + 1,
        white_player_id: byePlayer.id,
        black_player_id: null,
        is_bye: true,
      });
    }

    return {
      round_number: request.round_number,
      pairings,
      bye_player_id: byePlayer ? byePlayer.id : null,
      provider_id: DutchSwissProvider.id,
      metadata: {
        forced_repeats: forcedRepeats.map((r) => ({
          white_player_id: r.white.id,
          black_player_id: r.black.id,
          reason: r.reason,
        })),
        relaxed_color_constraints: relaxedColorConstraints,
        colour_relaxations: colourRelaxations,
        notes: [],
      },
    };
  },
};
