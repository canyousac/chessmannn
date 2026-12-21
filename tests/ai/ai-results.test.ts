import { describe, expect, it } from "vitest";

import { normalizeGame, resultsDTO } from "@/lib/ai/tools.server";
import { whiteScoreFor } from "@/services/round/rounds.schema";
import type { PublicTournamentSnapshot } from "@/services/public/public.types";

type Row = PublicTournamentSnapshot["rounds"][number]["pairings"][number];
const game = (result_code: string | null, extra: Partial<Row> = {}): Row =>
  ({
    board_number: 4,
    white_player_id: "w",
    black_player_id: "b",
    white_name: "Sai Shetty",
    black_name: "Aditya Verma",
    white_registration_number: null,
    black_registration_number: null,
    is_bye: false,
    result_code,
    white_score: null,
    ...extra,
  }) as Row;

describe("result normalization", () => {
  it("White wins → 1-0", () => {
    expect(normalizeGame(game("1-0"))).toMatchObject({
      whitePlayer: "Sai Shetty",
      blackPlayer: "Aditya Verma",
      result: "1-0",
      winner: "Sai Shetty",
      loser: "Aditya Verma",
    });
  });

  it("Black wins → 0-1 (the reported round-2 board-4 case)", () => {
    expect(normalizeGame(game("0-1"))).toMatchObject({
      whitePlayer: "Sai Shetty",
      blackPlayer: "Aditya Verma",
      result: "0-1",
      outcome: "black won",
      winner: "Aditya Verma",
      loser: "Sai Shetty",
    });
  });

  it("Draw → ½-½ with no winner", () => {
    expect(normalizeGame(game("0.5-0.5"))).toMatchObject({
      result: "½-½",
      outcome: "draw",
      winner: null,
      loser: null,
    });
  });

  it("forfeits use standard notation and are flagged", () => {
    expect(normalizeGame(game("forfeit_w"))).toMatchObject({
      result: "0-1",
      winner: "Aditya Verma",
      forfeit: true,
    });
    expect(normalizeGame(game("forfeit_b"))).toMatchObject({
      result: "1-0",
      winner: "Sai Shetty",
      forfeit: true,
    });
  });

  it("bye is not a chess game", () => {
    const bye = normalizeGame(
      game("bye", { is_bye: true, black_name: null, black_player_id: null }),
    );
    expect(bye).toEqual({ type: "bye", player: "Sai Shetty", pointsAwarded: 1 });
    expect(bye).not.toHaveProperty("result");
    expect(bye).not.toHaveProperty("winner");
  });

  it("unplayed and pending games carry no winner", () => {
    expect(normalizeGame(game("unplayed"))).toMatchObject({ result: "unplayed", winner: null });
    expect(normalizeGame(game(null))).toMatchObject({ result: null, status: "not played yet" });
  });

  it("agrees with the shared whiteScoreFor rule used by standings", () => {
    for (const [code, expected] of [
      ["1-0", "1-0"],
      ["0-1", "0-1"],
      ["0.5-0.5", "½-½"],
      ["forfeit_b", "1-0"],
      ["forfeit_w", "0-1"],
    ] as const) {
      const w = whiteScoreFor(code);
      expect(normalizeGame(game(code)).result).toBe(expected);
      expect(expected.startsWith(w === 0.5 ? "½" : String(w))).toBe(true);
    }
  });
});

describe("results DTO keeps names and colours associated", () => {
  const snap = {
    tournament: { player_fields: ["registration_number"] },
    rounds: [
      {
        round_number: 2,
        status: "completed",
        is_scored: true,
        pairings: [
          game("0-1", {
            white_registration_number: "K-1",
            black_registration_number: "K-2",
          }),
          game("bye", {
            board_number: 5,
            white_name: "Siva",
            black_name: null,
            is_bye: true,
            white_registration_number: "K-9",
          }),
        ],
      },
    ],
  } as unknown as PublicTournamentSnapshot;

  it("returns normalized games and byes in board order", () => {
    expect(resultsDTO(snap, { roundNumber: 2 })).toEqual({
      rounds: [
        {
          round: 2,
          status: "completed",
          games: [
            {
              board: 4,
              type: "game",
              whitePlayer: "Sai Shetty",
              blackPlayer: "Aditya Verma",
              result: "0-1",
              outcome: "black won",
              winner: "Aditya Verma",
              loser: "Sai Shetty",
              whiteNo: "K-1",
              blackNo: "K-2",
            },
          ],
          byes: [{ board: 5, type: "bye", player: "Siva", pointsAwarded: 1, playerNo: "K-9" }],
        },
      ],
    });
  });

  it("does not mutate the shared public snapshot", () => {
    const before = JSON.stringify(snap);
    resultsDTO(snap, {});
    expect(JSON.stringify(snap)).toBe(before);
  });
});
