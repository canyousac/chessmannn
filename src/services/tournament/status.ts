/**
 * Tournament lifecycle status helpers.
 *
 * The database enum uses `finished` for a tournament whose final round is
 * scored, while several engine-facing APIs speak of a "completed" tournament.
 * Both mean the same thing: the Swiss is over and its standings are final.
 */
export const COMPLETED_TOURNAMENT_STATUSES = ["completed", "finished", "archived"] as const;

/** The canonical database value for a finished tournament (`tournament_status` enum). */
export const CANONICAL_COMPLETED_TOURNAMENT_STATUS = "finished" as const;

export function isTournamentCompleted(status?: string | null): boolean {
  if (!status) return false;
  return (COMPLETED_TOURNAMENT_STATUSES as readonly string[]).includes(status);
}
