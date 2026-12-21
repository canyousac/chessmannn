/**
 * Round auto-completion — pure rules shared by server, client and tests.
 * The database mirrors `isRoundReadyForAutoCompletion` in
 * `round_ready_for_auto_completion` (migration 20260950000000).
 */

export const AUTO_COMPLETE_DELAY_MS = 10 * 60 * 1000;

/** Result codes that are final for a playable board. */
const FINAL_CODES = new Set(["1-0", "0-1", "0.5-0.5", "forfeit_w", "forfeit_b"]);

export interface AutoCompletionPairing {
  is_bye?: boolean;
  result?: { result_code?: string | null } | null;
}

/** Every playable board has a final result; byes are never required. */
export function isRoundReadyForAutoCompletion(pairings: AutoCompletionPairing[]): boolean {
  if (pairings.length === 0) return false;
  return pairings.every((p) => Boolean(p.is_bye) || FINAL_CODES.has(p.result?.result_code ?? ""));
}

/** Playable (non-bye) board counts for the confirmation copy. */
export function playableBoardCounts(pairings: AutoCompletionPairing[]): {
  total: number;
  resulted: number;
} {
  const playable = pairings.filter((p) => !p.is_bye);
  return {
    total: playable.length,
    resulted: playable.filter((p) => FINAL_CODES.has(p.result?.result_code ?? "")).length,
  };
}

/** The deadline-based invariant: due when the persisted deadline has passed. */
export function isAutoCompletionDue(
  round: { status: string; auto_complete_at: string | null },
  nowMs: number,
): boolean {
  if (round.status !== "in_progress" || !round.auto_complete_at) return false;
  const at = Date.parse(round.auto_complete_at);
  return Number.isFinite(at) && at <= nowMs;
}

/** Remaining ms, never negative. */
export function remainingMs(autoCompleteAt: string, nowMs: number): number {
  return Math.max(0, Date.parse(autoCompleteAt) - nowMs);
}

export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
