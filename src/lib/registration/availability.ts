// Single source of truth for "can this form take a registration right now?"
//
// Every surface asks this one function: the admin Registration Center, the
// public registration page (through `decorate()` in
// publicRegistration.functions.ts) and the SQL write path, which mirrors these
// rules in `public_submit_registration`.
//
// Effective availability: OPEN only when the form is published, the form's
// own closes_at (if any) has not passed, and the linked tournament/event is
// still active. A finished/archived tournament or completed/archived event
// closes the form automatically.

import type { CapacityResult } from "./capacity";
import { TOURNAMENT_CLOSED_REGISTRATION_MESSAGE } from "./tournament-availability";
import { isTournamentCompleted } from "@/services/tournament/status";

export type RegistrationAvailabilityState =
  "open" | "not_open_yet" | "closed" | "full" | "unavailable";

export interface RegistrationAvailabilityInput {
  /** `registration_forms.status`: draft | published | closed. */
  formStatus: string | null | undefined;
  opensAt?: string | null;
  closesAt?: string | null;
  tournamentStatus?: string | null;
  eventStatus?: string | null;
  /** Pre-resolved by the shared capacity engine. */
  capacity: CapacityResult;
  /** Injectable clock for tests. */
  now?: number;
}

export interface RegistrationAvailability {
  state: RegistrationAvailabilityState;
  isOpen: boolean;
  /** Null when open. */
  reason: string | null;
}

export const REGISTRATION_AVAILABILITY_MESSAGES = {
  draft: "This registration link is not available.",
  closed: "Registrations are closed",
  not_open_yet: "Registration has not opened yet.",
  deadline: "Registrations are closed",
  full: "Registration is full — no seats remain.",
  unavailableTournament: TOURNAMENT_CLOSED_REGISTRATION_MESSAGE,
  unavailableEvent: "Registration is unavailable for this event.",
} as const;

function parse(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Resolves the authoritative registration availability state. */
export function resolveRegistrationAvailability(
  input: RegistrationAvailabilityInput,
): RegistrationAvailability {
  const now = input.now ?? Date.now();
  const published = input.formStatus === "published";

  const blocked = (state: RegistrationAvailabilityState, reason: string) => ({
    state,
    isOpen: false,
    reason,
  });

  if (input.formStatus === "closed") {
    return blocked("closed", REGISTRATION_AVAILABILITY_MESSAGES.closed);
  }
  if (!published) {
    return blocked("closed", REGISTRATION_AVAILABILITY_MESSAGES.draft);
  }

  const opensAt = parse(input.opensAt);
  if (opensAt !== null && now < opensAt) {
    return blocked("not_open_yet", REGISTRATION_AVAILABILITY_MESSAGES.not_open_yet);
  }

  const closesAt = parse(input.closesAt);
  if (closesAt !== null && now > closesAt) {
    return blocked("closed", REGISTRATION_AVAILABILITY_MESSAGES.deadline);
  }

  // The tournament/event lifecycle closes the form automatically.
  if (isTournamentCompleted(input.tournamentStatus) || isEventCompleted(input.eventStatus)) {
    return blocked("closed", REGISTRATION_AVAILABILITY_MESSAGES.closed);
  }

  // Capacity last: "full" is a distinct state, never reported as "closed".
  if (input.capacity.decision === "reject") {
    return blocked("full", input.capacity.reason || REGISTRATION_AVAILABILITY_MESSAGES.full);
  }

  return { state: "open", isOpen: true, reason: null };
}

/**
 * True when the tournament lifecycle blocks registration *given the form's own
 * state*. Kept so callers do not re-derive the phase rule.
 */
export function isRegistrationBlockedByPhase(
  tournamentStatus: string | null | undefined,
  formStatus: string | null | undefined,
): boolean {
  void formStatus;
  return isTournamentCompleted(tournamentStatus);
}

/** Event lifecycle: `completed` and `archived` events take no new entries. */
export function isEventCompleted(status: string | null | undefined): boolean {
  return status === "completed" || status === "archived";
}

/**
 * The status organizers see on list cards: a published form reads `closed`
 * once its close time passes or its tournament/event has ended.
 */
export function effectiveFormStatus<S extends string>(input: {
  formStatus: S;
  closesAt: string | null;
  tournamentStatus: string | null;
  eventStatus: string | null;
  now?: number;
}): S | "closed" {
  if (input.formStatus !== "published") return input.formStatus;
  const closesAt = parse(input.closesAt);
  if (closesAt !== null && (input.now ?? Date.now()) > closesAt) return "closed";
  if (isTournamentCompleted(input.tournamentStatus) || isEventCompleted(input.eventStatus)) {
    return "closed";
  }
  return input.formStatus;
}
