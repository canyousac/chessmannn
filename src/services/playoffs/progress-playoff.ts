import type { MatchSlot, PlayoffMatch, PlayoffMatchResult } from "./playoffs.types";

/**
 * Pure playoff progression (Phase 14, ADR-0018).
 *
 * Recording a result only touches the match itself and the single downstream
 * slot the winner advances into — never the whole bracket, and never the main
 * tournament.
 */

/** Minimal shape the progression needs; real matches satisfy it. */
export interface ProgressMatch {
  id: string;
  round_number: number;
  board_number: number;
  white_player_id: string | null;
  black_player_id: string | null;
  result: PlayoffMatchResult | null;
  winner_player_id: string | null;
  next_match_id: string | null;
  next_slot: MatchSlot | null;
  is_bye: boolean;
  replay_count: number;
}

export interface MatchPatch {
  id: string;
  result?: PlayoffMatchResult | null;
  winner_player_id?: string | null;
  white_player_id?: string | null;
  black_player_id?: string | null;
  replay_count?: number;
}

export interface ProgressOutcome {
  patches: MatchPatch[];
  /** A draw leaves the match undecided: organizer must replay it. */
  replayRequired: boolean;
  /** Winner of the recorded match, when decided. */
  winner_player_id: string | null;
  /** Champion once the final is decided. */
  champion_player_id: string | null;
  isComplete: boolean;
}

export function winnerOf(match: ProgressMatch, result: PlayoffMatchResult): string | null {
  if (result === "white_win") return match.white_player_id;
  if (result === "black_win") return match.black_player_id;
  return null;
}

/** A match can be played once both seats are filled and it is not a bye. */
export function isPlayable(match: ProgressMatch): boolean {
  return !match.is_bye && !!match.white_player_id && !!match.black_player_id;
}

export function finalMatch<T extends ProgressMatch>(matches: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const m of matches) {
    if (m.next_match_id === null && (!best || m.round_number > best.round_number)) best = m;
  }
  return best;
}

export function bracketChampion(matches: readonly ProgressMatch[]): string | null {
  return finalMatch(matches)?.winner_player_id ?? null;
}

export function isBracketComplete(matches: readonly ProgressMatch[]): boolean {
  return bracketChampion(matches) !== null;
}

/**
 * Apply a result to one match and advance its winner.
 *
 * Draws are legal but undecided — the match keeps `winner_player_id = null`,
 * `replay_count` is bumped, and the downstream slot is left untouched so the
 * organizer can replay (rapid/blitz/armageddon tiebreak game).
 */
export function applyResult(
  matches: readonly ProgressMatch[],
  matchId: string,
  result: PlayoffMatchResult,
): ProgressOutcome {
  const match = matches.find((m) => m.id === matchId);
  if (!match) throw new Error("Playoff match not found");
  if (match.is_bye) throw new Error("A bye cannot have a result");
  if (!isPlayable(match)) throw new Error("Both players must be known before recording a result");

  const winner = winnerOf(match, result);
  const patches: MatchPatch[] = [];

  if (winner === null) {
    patches.push({
      id: match.id,
      result,
      winner_player_id: null,
      replay_count: match.replay_count + 1,
    });
    return {
      patches,
      replayRequired: true,
      winner_player_id: null,
      champion_player_id: null,
      isComplete: false,
    };
  }

  patches.push({ id: match.id, result, winner_player_id: winner });

  if (match.next_match_id && match.next_slot) {
    const next = matches.find((m) => m.id === match.next_match_id);
    if (next) {
      const patch: MatchPatch =
        match.next_slot === "white"
          ? { id: next.id, white_player_id: winner }
          : { id: next.id, black_player_id: winner };
      // Re-entering a slot invalidates a result already recorded downstream.
      if (next.result) {
        patch.result = null;
        patch.winner_player_id = null;
      }
      patches.push(patch);
    }
  }

  const isFinal = match.next_match_id === null;
  return {
    patches,
    replayRequired: false,
    winner_player_id: winner,
    champion_player_id: isFinal ? winner : null,
    isComplete: isFinal,
  };
}

/**
 * Clear a recorded result: the match reopens and the downstream slot the
 * winner occupied is emptied (along with any result recorded there).
 */
export function clearResult(matches: readonly ProgressMatch[], matchId: string): MatchPatch[] {
  const match = matches.find((m) => m.id === matchId);
  if (!match) throw new Error("Playoff match not found");
  if (match.is_bye) throw new Error("A bye has no result to clear");

  const patches: MatchPatch[] = [{ id: match.id, result: null, winner_player_id: null }];
  if (match.winner_player_id && match.next_match_id && match.next_slot) {
    const next = matches.find((m) => m.id === match.next_match_id);
    if (next) {
      patches.push({
        id: next.id,
        ...(match.next_slot === "white" ? { white_player_id: null } : { black_player_id: null }),
        result: null,
        winner_player_id: null,
      });
    }
  }
  return patches;
}

/** Round status derived from its matches — never stored ahead of the facts. */
export function deriveRoundStatus(
  matches: readonly ProgressMatch[],
): "pending" | "paired" | "in_progress" | "completed" {
  const live = matches.filter((m) => !m.is_bye);
  if (live.length === 0) return "completed";
  if (live.every((m) => m.winner_player_id)) return "completed";
  if (live.some((m) => m.result)) return "in_progress";
  if (live.every((m) => isPlayable(m))) return "paired";
  return "pending";
}

/** Bracket summary lines for reports and the public page. */
export function bracketSummary(matches: readonly PlayoffMatch[]): string[] {
  return [...matches]
    .filter((m) => !m.is_bye)
    .sort((a, b) => a.round_number - b.round_number || a.board_number - b.board_number)
    .map((m) => `R${m.round_number}.${m.board_number}`);
}
