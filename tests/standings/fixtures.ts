import type { StandingsInput, StandingsInputRound } from "@/services/standings/standings.types";

export function player(id: string, name: string, rating = 1500) {
  return { id, name, rating, is_active: true };
}

export function played(
  white: string,
  black: string,
  code: "1-0" | "0-1" | "0.5-0.5" | "forfeit_w" | "forfeit_b" | "unplayed" | null,
) {
  return {
    white_player_id: white,
    black_player_id: black,
    is_bye: false,
    result_code: code,
  };
}

export function bye(player: string, code: "bye" | "unplayed" | null = "bye") {
  return {
    white_player_id: player,
    black_player_id: null,
    is_bye: true,
    result_code: code,
  };
}

export function round(
  number: number,
  pairings: StandingsInputRound["pairings"],
  scored = true,
): StandingsInputRound {
  return { round_number: number, is_scored: scored, pairings };
}

/**
 * Deterministic 4-player double round-robin-lite Swiss:
 *   Round 1: A>B, C>D    (A=1, C=1, B=0, D=0)
 *   Round 2: A=C, B>D    (A=1.5, C=1.5, B=1, D=0)
 *   Round 3: A>D, C>B    (A=2.5, C=2.5, B=1, D=0)
 * Final standings: A, C tied on 2.5. B on 1. D on 0.
 */
export function fourPlayerSwiss(): StandingsInput {
  return {
    players: [player("a", "Alice"), player("b", "Bob"), player("c", "Carol"), player("d", "Dan")],
    rounds: [
      round(1, [played("a", "b", "1-0"), played("c", "d", "1-0")]),
      round(2, [played("a", "c", "0.5-0.5"), played("b", "d", "1-0")]),
      round(3, [played("a", "d", "1-0"), played("c", "b", "1-0")]),
    ],
    tiebreakOrder: ["buchholz", "sonneborn_berger", "wins"],
  };
}

/** 5-player odd tournament with a bye each round. */
export function fivePlayerWithByes(): StandingsInput {
  return {
    players: ["a", "b", "c", "d", "e"].map((id) => player(id, id.toUpperCase())),
    rounds: [
      round(1, [played("a", "b", "1-0"), played("c", "d", "1-0"), bye("e")]),
      round(2, [played("a", "c", "0.5-0.5"), played("b", "e", "1-0"), bye("d")]),
      round(3, [played("a", "d", "1-0"), played("c", "e", "1-0"), bye("b")]),
    ],
    tiebreakOrder: ["buchholz", "sonneborn_berger"],
  };
}
