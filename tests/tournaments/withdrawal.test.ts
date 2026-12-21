// In-memory/pure tests (no database). Server authorization is covered by the
// operation registry assertion below; no live-database integration suite exists here.
import { describe, expect, it } from "vitest";
import {
  canRemoveEnrollment,
  planWithdrawal,
  toWithdrawalRounds,
  type WithdrawalRound,
} from "@/lib/tournaments/withdrawal";
import { getPairingProvider } from "@/lib/pairing";
import type { PairingCandidate } from "@/lib/pairing/types";
import { computePlayerStats } from "@/services/standings/compute-stats";
import { TOURNAMENT_OPERATIONS } from "@/services/academy/operation-authorization";

const active = { is_active: true, withdrawn_round: null };
const done = (n: number): WithdrawalRound => ({
  round_number: n,
  status: "completed",
  published_at: "x",
  player_paired: true,
  player_result_recorded: true,
});

describe("planWithdrawal", () => {
  it("withdraws after Round 1 effective from Round 2", () => {
    expect(planWithdrawal(active, [done(1)])).toEqual({
      kind: "withdraw",
      effectiveRound: 2,
      correction: null,
    });
  });

  it("withdraws after Round 3 effective from Round 4", () => {
    expect(planWithdrawal(active, [done(1), done(2), done(3)])).toMatchObject({
      effectiveRound: 4,
    });
  });

  it("before any round, effective from Round 1", () => {
    expect(planWithdrawal(active, [])).toMatchObject({ effectiveRound: 1 });
  });

  it("is idempotent for an already withdrawn player", () => {
    expect(planWithdrawal({ is_active: false, withdrawn_round: 3 }, [done(1)])).toEqual({
      kind: "already_withdrawn",
      withdrawnRound: 3,
    });
  });

  it("requires acknowledgement when the next round is paired but unpublished", () => {
    const r2: WithdrawalRound = {
      round_number: 2,
      status: "paired",
      published_at: null,
      player_paired: true,
      player_result_recorded: false,
    };
    expect(planWithdrawal(active, [done(1), r2])).toEqual({
      kind: "needs_acknowledgement",
      affectedRound: 2,
      correction: "regenerate_pairings",
    });
    expect(planWithdrawal(active, [done(1), r2], { acknowledgePairedRound: true })).toMatchObject({
      kind: "withdraw",
      effectiveRound: 2,
      correction: "regenerate_pairings",
    });
  });

  it("asks the arbiter to record a result when the paired round is published", () => {
    const r2: WithdrawalRound = {
      round_number: 2,
      status: "in_progress",
      published_at: "x",
      player_paired: true,
      player_result_recorded: false,
    };
    expect(planWithdrawal(active, [done(1), r2])).toMatchObject({
      kind: "needs_acknowledgement",
      correction: "record_result",
    });
  });

  it("an already recorded result in the open round stands", () => {
    const r2 = { ...done(2), status: "in_progress" as const };
    expect(planWithdrawal(active, [done(1), r2])).toMatchObject({ effectiveRound: 3 });
  });

  it("a bye in the open round counts as decided", () => {
    const rounds = toWithdrawalRounds(
      [
        {
          round_number: 1,
          status: "paired",
          published_at: null,
          pairings: [{ is_bye: true, white_player_id: "p", black_player_id: null, results: null }],
        },
      ],
      "p",
    );
    expect(planWithdrawal(active, rounds)).toMatchObject({ kind: "withdraw", effectiveRound: 2 });
  });
});

describe("removal vs withdrawal", () => {
  it("blocks removing an enrollment that has games", () => {
    expect(canRemoveEnrollment(1)).toBe(false);
    expect(canRemoveEnrollment(0)).toBe(true);
  });

  it("withdraw is a players-permission mutation", () => {
    expect(TOURNAMENT_OPERATIONS["players.withdraw"]).toEqual({
      permission: "players",
      mutation: true,
    });
  });
});

describe("pairing and standings with a withdrawn player", () => {
  const cand = (id: string, extra: Partial<PairingCandidate> = {}): PairingCandidate => ({
    player_id: id,
    name: id,
    rating: 1500,
    seed: null,
    score: 0,
    opponents: [],
    colors: [],
    has_received_bye: false,
    ...extra,
  });

  it("never pairs a withdrawn player, while a late entrant is paired", () => {
    const proposal = getPairingProvider("dutch_swiss").generate({
      tournament_id: "t",
      round_number: 2,
      allow_repeat_opponents: false,
      total_rounds: 5,
      candidates: [
        cand("a", { score: 1, opponents: ["w"], colors: ["W"] }),
        cand("w", { score: 0, opponents: ["a"], colors: ["B"], is_active: false }),
        cand("b", { score: 1, opponents: ["c"], colors: ["W"] }),
        cand("c", { score: 0, opponents: ["b"], colors: ["B"] }),
        cand("late"),
      ],
    });
    const ids = proposal.pairings.flatMap((p) => [p.white_player_id, p.black_player_id]);
    expect(ids).not.toContain("w");
    expect(ids).toContain("late");
  });

  it("keeps the withdrawn player's and opponent's historical results", () => {
    const stats = computePlayerStats({
      players: [
        { id: "a", name: "A", rating: 1500 },
        { id: "w", name: "W", rating: 1500, is_active: false },
      ],
      rounds: [
        {
          round_number: 1,
          is_scored: true,
          pairings: [
            { white_player_id: "a", black_player_id: "w", is_bye: false, result_code: "0-1" },
          ],
        },
      ],
      tiebreakOrder: [],
    });
    expect(stats.get("w")!.score).toBe(1);
    expect(stats.get("w")!.is_active).toBe(false);
    expect(stats.get("a")!.score).toBe(0);
    expect(stats.get("a")!.gamesPlayed).toBe(1);
  });
});
