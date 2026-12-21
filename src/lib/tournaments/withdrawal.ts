// FIDE-style player withdrawal (pure domain, no IO).
//
// Withdrawal is a lifecycle state on the enrollment (`tournament_players.is_active
// = false` + `withdrawn_round`), never a deletion. Completed pairings, results and
// opponents' points stay untouched; the pairing engine already admits only
// active enrollments. Rule references: FIDE General Handling Rules for Swiss
// Tournaments (withdrawn players are not paired; unplayed rounds are not
// invented) and FIDE Competition Rules (results of played games stand).
// See docs/player-withdrawal.md.

import type { RoundStatus } from "@/services/round/rounds.schema";

export interface WithdrawalEnrollment {
  is_active: boolean;
  withdrawn_round: number | null;
}

export interface WithdrawalRound {
  round_number: number;
  status: RoundStatus;
  published_at: string | null;
  /** The withdrawing player appears on a board (or bye) in this round. */
  player_paired: boolean;
  /** A result is already recorded for the player's board in this round. */
  player_result_recorded: boolean;
}

/** How the arbiter must fix a round that still lists the withdrawn player. */
export type WithdrawalCorrection =
  /** Unpublished pairings: regenerate the round so the player drops out. */
  | "regenerate_pairings"
  /** Published / in-progress: the arbiter records the outcome (e.g. forfeit). */
  | "record_result";

export type WithdrawalPlan =
  | { kind: "already_withdrawn"; withdrawnRound: number | null }
  | { kind: "withdraw"; effectiveRound: number; correction: null }
  | {
      kind: "withdraw";
      effectiveRound: number;
      correction: WithdrawalCorrection;
      affectedRound: number;
    }
  | {
      kind: "needs_acknowledgement";
      affectedRound: number;
      correction: WithdrawalCorrection;
    };

function correctionFor(round: WithdrawalRound): WithdrawalCorrection {
  return round.published_at || round.status !== "paired" ? "record_result" : "regenerate_pairings";
}

/**
 * Decides what a withdrawal means given the round history. Never proposes a
 * result: when the player is still on an unfinished board the arbiter must
 * acknowledge the correction workflow first.
 */
export function planWithdrawal(
  enrollment: WithdrawalEnrollment,
  rounds: readonly WithdrawalRound[],
  options: { acknowledgePairedRound?: boolean } = {},
): WithdrawalPlan {
  if (!enrollment.is_active) {
    return { kind: "already_withdrawn", withdrawnRound: enrollment.withdrawn_round };
  }

  const ordered = [...rounds].sort((a, b) => a.round_number - b.round_number);
  const open = ordered.find((r) => r.status !== "completed");
  const lastCompleted = ordered
    .filter((r) => r.status === "completed")
    .reduce((max, r) => Math.max(max, r.round_number), 0);

  if (!open) return { kind: "withdraw", effectiveRound: lastCompleted + 1, correction: null };

  if (!open.player_paired) {
    return { kind: "withdraw", effectiveRound: open.round_number, correction: null };
  }

  // The game in the open round is already decided: it stands, and the player
  // withdraws from the round after it.
  if (open.player_result_recorded) {
    return { kind: "withdraw", effectiveRound: open.round_number + 1, correction: null };
  }

  const correction = correctionFor(open);
  if (!options.acknowledgePairedRound) {
    return { kind: "needs_acknowledgement", affectedRound: open.round_number, correction };
  }
  return {
    kind: "withdraw",
    effectiveRound: open.round_number,
    correction,
    affectedRound: open.round_number,
  };
}

/** Removing an enrollment is only safe when it has no pairing history. */
export function canRemoveEnrollment(pairedRoundCount: number): boolean {
  return pairedRoundCount === 0;
}

export const REMOVE_WITH_HISTORY_MESSAGE =
  "This player already has games in this tournament. Use Withdraw player instead so their results and their opponents' results are kept.";

export function correctionMessage(correction: WithdrawalCorrection, round: number): string {
  return correction === "regenerate_pairings"
    ? `Round ${round} is already paired with this player. After withdrawing, regenerate Round ${round} pairings so they are left out.`
    : `Round ${round} is published with this player on a board. Their game stays; record its result (for example a forfeit) as the arbiter decides.`;
}

interface RawRoundWithPairings {
  round_number: number;
  status: RoundStatus;
  published_at: string | null;
  pairings: Array<{
    is_bye?: boolean;
    white_player_id: string | null;
    black_player_id: string | null;
    results: { result_code: string }[] | { result_code: string } | null;
  }> | null;
}

/** Projects stored rounds onto one player's participation, read-only. */
export function toWithdrawalRounds(
  rows: readonly RawRoundWithPairings[],
  playerId: string,
): WithdrawalRound[] {
  return rows.map((row) => {
    const board = (row.pairings ?? []).find(
      (p) => p.white_player_id === playerId || p.black_player_id === playerId,
    );
    const result = Array.isArray(board?.results) ? board?.results[0] : board?.results;
    return {
      round_number: row.round_number,
      status: row.status,
      published_at: row.published_at,
      player_paired: Boolean(board),
      // A bye is scored by the pairing itself; no board result is pending.
      player_result_recorded: Boolean(board?.is_bye) || Boolean(result?.result_code),
    };
  });
}
