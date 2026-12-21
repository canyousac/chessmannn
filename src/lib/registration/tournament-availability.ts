// Phase 2 regression fix — one place that decides whether a tournament's
// lifecycle status blocks registration.
//
// The database enum `tournament_status` is
// ('draft','registration','running','finished','archived'); there is no
// 'completed' value. Never compare tournament status with hardcoded strings —
// always go through the canonical helper in @/services/tournament/status.

import { isTournamentCompleted } from "@/services/tournament/status";

/** True when the tournament is finished/archived and can no longer take entries. */
export function isRegistrationBlockedByTournamentStatus(status?: string | null): boolean {
  return isTournamentCompleted(status);
}

export const TOURNAMENT_CLOSED_REGISTRATION_MESSAGE =
  "Registration is unavailable for this tournament.";
