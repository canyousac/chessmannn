/**
 * Pure rules for player deletion vs. archiving (Bug Fix Sprint).
 *
 * A player that has never appeared in tournament history can be deleted
 * outright. As soon as any tournament artefact references the player we
 * refuse the delete and offer archiving instead — historical pairings,
 * results and standings must never be cascade-deleted (ADR-0003).
 */
export interface PlayerReferenceCounts {
  /** Rows in `pairings` where the player is white or black. */
  pairings: number;
  /** Rows in `tournament_players` (enrolments). */
  enrollments: number;
  /** Rows in `player_round_state`. */
  roundStates: number;
}

export const NO_REFERENCES: PlayerReferenceCounts = {
  pairings: 0,
  enrollments: 0,
  roundStates: 0,
};

export function totalReferences(counts: PlayerReferenceCounts): number {
  return counts.pairings + counts.enrollments + counts.roundStates;
}

export function canDeletePlayer(counts: PlayerReferenceCounts): boolean {
  return totalReferences(counts) === 0;
}

/**
 * Friendly, user-facing explanation of why a player cannot be deleted.
 * Returns `null` when deletion is allowed.
 */
export function deletionBlockedMessage(
  playerName: string,
  counts: PlayerReferenceCounts,
): string | null {
  if (canDeletePlayer(counts)) return null;
  const parts: string[] = [];
  if (counts.pairings > 0) parts.push(`${counts.pairings} pairing(s)`);
  if (counts.enrollments > 0) parts.push(`${counts.enrollments} tournament roster(s)`);
  if (counts.roundStates > 0) parts.push(`${counts.roundStates} round record(s)`);
  return (
    `“${playerName}” appears in tournament history (${parts.join(", ")}), ` +
    `so deleting would destroy those records. Archive the player instead — ` +
    `they stay out of new tournaments while all history is preserved.`
  );
}
