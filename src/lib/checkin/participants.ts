// Phase 6.0 Sprint 6 — the active participant boundary (pure).
//
// Check-in is the authoritative participant boundary for every downstream
// participant-facing view (standings, cross table, players). This module owns
// exactly one decision: WHICH enrolled players count as active participants.
//
// It never redefines eligibility — the checked-in pool is resolved by the
// existing `resolvePairingPool` / `loadPairingPool` architecture and passed in.
//
// Two concepts are deliberately kept apart:
//   * active participant set — currently checked-in, eligible players;
//   * historical round participants — players actually paired in a generated
//     round. History is immutable: a player who played Round 1 stays visible
//     even if their attendance state later changes, and a late check-in never
//     back-fills an earlier round.

export interface HistoricalPairing {
  white_player_id: string | null;
  black_player_id: string | null;
}

export interface HistoricalRound {
  pairings: readonly HistoricalPairing[];
}

/** Every player who actually appears in a generated round (any round). */
export function collectHistoricalPlayerIds(rounds: readonly HistoricalRound[]): string[] {
  const ids = new Set<string>();
  for (const round of rounds) {
    for (const pairing of round.pairings ?? []) {
      if (pairing.white_player_id) ids.add(pairing.white_player_id);
      if (pairing.black_player_id) ids.add(pairing.black_player_id);
    }
  }
  return [...ids];
}

export interface ActiveParticipantsInput {
  /** Player ids enrolled in the tournament (`tournament_players`). */
  enrolledPlayerIds: readonly string[];
  /** Player ids resolved by the check-in pool (confirmed + paid + checked in). */
  checkedInPlayerIds: readonly string[];
  /** Player ids appearing in already generated rounds. */
  historicalPlayerIds: readonly string[];
  /**
   * `false` when the tournament has no registrations at all (players enrolled
   * directly). Attendance cannot gate a pool check-in never covered, so the
   * enrolment list is used unchanged.
   */
  usesCheckIn: boolean;
}

/**
 * Active participants = currently checked-in players, plus anyone already
 * present in tournament history (so historical results are never orphaned).
 */
export function resolveActiveParticipantIds(input: ActiveParticipantsInput): Set<string> {
  if (!input.usesCheckIn) return new Set(input.enrolledPlayerIds);
  const active = new Set<string>(input.checkedInPlayerIds);
  for (const id of input.historicalPlayerIds) active.add(id);
  return active;
}

/** Keeps only the active participants, preserving the incoming order. */
export function filterActiveParticipants<T extends { id: string }>(
  players: readonly T[],
  active: ReadonlySet<string>,
): T[] {
  return players.filter((p) => active.has(p.id));
}
