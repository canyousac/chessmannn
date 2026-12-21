import { describe, expect, it } from "vitest";
import fixtures from "./fixtures/dutch-swiss-fixtures.json";
import { DutchSwissProvider } from "@/lib/pairing/dutch-swiss-provider";
import type { PairingCandidate } from "@/lib/pairing/types";
import { toEnginePlayer } from "@/lib/pairing/dutch/types";
import { validatePairings } from "@/lib/pairing/dutch/validation";

interface FixtureRound {
  round_number: number;
  candidates: PairingCandidate[];
  expected: {
    bye_player_id: string | null;
    pairings: Array<{
      board_number: number;
      white_player_id: string;
      black_player_id: string | null;
      is_bye: boolean;
    }>;
  };
}

interface FixtureCase {
  name: string;
  total_rounds: number;
  rounds: FixtureRound[];
}

const cases = fixtures as unknown as FixtureCase[];

describe("DutchSwissProvider parity with the reference engine", () => {
  for (const testCase of cases) {
    describe(testCase.name, () => {
      for (const round of testCase.rounds) {
        it(`round ${round.round_number} matches the reference output`, () => {
          const proposal = DutchSwissProvider.generate({
            tournament_id: testCase.name,
            round_number: round.round_number,
            candidates: round.candidates,
            allow_repeat_opponents: false,
          });

          const boards = proposal.pairings.filter((p) => !p.is_bye);
          expect(boards).toEqual(round.expected.pairings);
          expect(proposal.bye_player_id).toEqual(round.expected.bye_player_id);
        });

        it(`round ${round.round_number} produces a valid round`, () => {
          const proposal = DutchSwissProvider.generate({
            tournament_id: testCase.name,
            round_number: round.round_number,
            candidates: round.candidates,
            allow_repeat_opponents: false,
          });

          const byId = new Map(
            round.candidates.map((c, i) => [c.player_id, toEnginePlayer(c, i)] as const),
          );
          const issues = validatePairings({
            players: [...byId.values()],
            pairings: proposal.pairings
              .filter((p) => !p.is_bye)
              .map(
                (p) =>
                  [byId.get(p.white_player_id)!, byId.get(p.black_player_id!)!] as [
                    ReturnType<typeof toEnginePlayer>,
                    ReturnType<typeof toEnginePlayer>,
                  ],
              ),
            byePlayer: proposal.bye_player_id ? byId.get(proposal.bye_player_id)! : null,
            boards: proposal.pairings.map((p) => p.board_number),
          });

          expect(issues.filter((i) => i.severity === "error")).toEqual([]);
        });
      }
    });
  }
});
