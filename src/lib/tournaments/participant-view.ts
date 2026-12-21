/**
 * Participant projection.
 *
 * A cross-academy participant may read the tournament they were linked to,
 * but only what a player needs: name, dates, format, status. Organizer-only
 * fields are blanked here rather than filtered in the UI, so no surface can
 * leak them by accident.
 */

export interface ParticipantVisibleTournament {
  registration_code: string | null;
  player_fields: string[] | null;
  venue_address?: string | null;
  venue_maps_url?: string | null;
}

/** Fields an organizer sees that a participant does not. */
export const PARTICIPANT_HIDDEN_FIELDS = [
  "registration_code",
  "player_fields",
  "venue_address",
  "venue_maps_url",
] as const;

export function narrowTournamentForParticipant<T extends ParticipantVisibleTournament>(
  tournament: T,
): T {
  return {
    ...tournament,
    registration_code: null,
    player_fields: null,
    venue_address: null,
    venue_maps_url: null,
  };
}
