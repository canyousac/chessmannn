/**
 * Pure event/section read decisions. The caller's standing is always judged
 * in the record's OWN organization; membership elsewhere grants nothing.
 * Kept free of I/O so the rules are unit-tested directly.
 */

export type EventStanding =
  | { kind: "staff" }
  | {
      kind: "orbiter";
      visibleEventIds: string[];
      tournaments: { id: string; eventId: string | null }[];
    }
  | {
      /** No membership in the host organization: explicit live grants only. */
      kind: "none";
      /** Event-level grants only; tournament-only grants never open the shell. */
      grantedEventIds: string[];
      tournaments: { id: string; eventId: string | null }[];
    };

export type EventReadDecision = { allowed: true; sectionIds: string[] | null } | { allowed: false };

export function decideEventRead(input: {
  eventId: string;
  standing: EventStanding;
  globalAdmin: boolean;
}): EventReadDecision {
  const { eventId, standing } = input;
  if (standing.kind === "staff") return { allowed: true, sectionIds: null };
  if (standing.kind === "orbiter") {
    if (!standing.visibleEventIds.includes(eventId)) return { allowed: false };
    return {
      allowed: true,
      sectionIds: standing.tournaments.filter((t) => t.eventId === eventId).map((t) => t.id),
    };
  }
  if (standing.grantedEventIds.includes(eventId)) {
    return {
      allowed: true,
      sectionIds: standing.tournaments.filter((t) => t.eventId === eventId).map((t) => t.id),
    };
  }
  return input.globalAdmin ? { allowed: true, sectionIds: null } : { allowed: false };
}

export type SectionStanding =
  | { kind: "staff" }
  | { kind: "orbiter"; tournamentIds: string[] }
  | { kind: "none"; tournamentIds: string[] };

export function decideSectionRead(input: {
  tournamentId: string;
  standing: SectionStanding;
  globalAdmin: boolean;
}): boolean {
  const { standing, tournamentId } = input;
  if (standing.kind === "staff") return true;
  if (standing.tournamentIds.includes(tournamentId)) return true;
  return standing.kind === "none" && input.globalAdmin;
}

/**
 * Events an Arbiter may open, from rows ALREADY filtered to live grants:
 * explicit event-level grants only. Tournament-only grants (event_id null)
 * never contribute their parent event.
 */
export function orbiterOpenableEventIds(
  liveGrants: readonly { event_id: string | null }[],
): string[] {
  return [...new Set(liveGrants.map((g) => g.event_id).filter((id): id is string => Boolean(id)))];
}
