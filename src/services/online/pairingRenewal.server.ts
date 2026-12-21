// Online Tournaments, Phase 6 correction — renewal concurrency guard.
//
// `*.server.ts` never reaches a client bundle.
//
// WHY THIS IS THE WHOLE MECHANISM
// -------------------------------
// The pairing intent has to be refreshed inside a one-minute window while a
// player waits. ChessManager has no scheduler, no queue worker and no durable
// background runtime, and adding one purely for this would be a large piece of
// infrastructure for a one-minute timer that only matters while a single
// player is looking at a single screen.
//
// So the smallest safe mechanism is used instead: the SERVER owns every
// decision (is this still Arena, is the player still joined, has the Arena
// started, has a game appeared, should we stop) and the waiting screen only
// asks "now?" on the cadence the server hands back. The renewal is not a
// browser polling loop over app data — it is bounded by the waiting state, it
// carries no parameters, and the server can end it at any tick.
//
// This module holds the only piece of state that mechanism needs: a per-player
// in-flight flag, so two tabs, a double click or an overlapping tick can never
// produce two concurrent renewal requests for the same player.

/** `${profileId}:${tournamentId}` for every renewal currently running. */
const inFlight = new Set<string>();

function keyFor(profileId: string, tournamentId: string): string {
  return `${profileId}:${tournamentId}`;
}

/** True while a renewal for this player and tournament is already running. */
export function renewalInFlight(profileId: string, tournamentId: string): boolean {
  return inFlight.has(keyFor(profileId, tournamentId));
}

/**
 * Runs `task` only when no renewal is already running for this player.
 *
 * Returns `null` when one is — the caller reports `in_flight` and issues no
 * Lichess request at all, so the serialized provider queue never receives a
 * duplicate from this flow.
 */
export async function withRenewalLock<T>(
  profileId: string,
  tournamentId: string,
  task: () => Promise<T>,
): Promise<T | null> {
  const key = keyFor(profileId, tournamentId);
  if (inFlight.has(key)) return null;
  inFlight.add(key);
  try {
    return await task();
  } finally {
    inFlight.delete(key);
  }
}

/** Test seam only. Never called by application code. */
export function resetRenewalLocks(): void {
  inFlight.clear();
}
