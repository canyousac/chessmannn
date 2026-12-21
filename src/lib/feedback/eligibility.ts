// Feedback form lifecycle eligibility — the TypeScript mirror of the
// server-enforced SQL function public.feedback_form_is_open() (migration
// 20261020000100). The UI uses this for display only; the database always has
// the final word on reads and submissions.

export type FeedbackFormStatus = "published" | "closed";

/** Terminal event states that allow feedback (events.lifecycle enum). */
export const FEEDBACK_TERMINAL_EVENT_STATUSES = ["completed", "archived"] as const;
/** Terminal tournament states that allow feedback (tournament_status enum). */
export const FEEDBACK_TERMINAL_TOURNAMENT_STATUSES = ["finished", "archived"] as const;

export interface FeedbackEligibilityInput {
  formStatus: FeedbackFormStatus;
  /** Persisted event status, when the form belongs to an event. */
  eventStatus?: string | null;
  /** Statuses of every tournament attached to the event (empty = none). */
  eventTournamentStatuses?: readonly string[];
  /** Persisted tournament status, when the form belongs to a tournament. */
  tournamentStatus?: string | null;
}

/**
 * A form is open when it is not closed AND its target reached a terminal
 * lifecycle state. For events, every attached tournament must also be
 * finished/archived, so one unfinished section keeps the event form closed;
 * an event with no tournaments is decided by its own status. Because this is
 * evaluated live, reopening the target closes the form again.
 */
export function isFeedbackEligible(input: FeedbackEligibilityInput): boolean {
  if (input.formStatus === "closed") return false;
  if (input.tournamentStatus !== undefined && input.tournamentStatus !== null) {
    return (FEEDBACK_TERMINAL_TOURNAMENT_STATUSES as readonly string[]).includes(
      input.tournamentStatus,
    );
  }
  if (input.eventStatus !== undefined && input.eventStatus !== null) {
    const sections = input.eventTournamentStatuses ?? [];
    // With tournaments, finishing all of them is enough; the event's own
    // status need not be moved to completed.
    if (sections.length > 0) {
      return sections.every((status) =>
        (FEEDBACK_TERMINAL_TOURNAMENT_STATUSES as readonly string[]).includes(status),
      );
    }
    return (FEEDBACK_TERMINAL_EVENT_STATUSES as readonly string[]).includes(input.eventStatus);
  }
  return false;
}

/** Why a form is not open, for organizer-facing hints. */
export function feedbackEligibilityReason(input: FeedbackEligibilityInput): string | null {
  if (input.formStatus === "closed") return "The form was closed manually.";
  if (input.tournamentStatus != null) {
    return isFeedbackEligible(input)
      ? null
      : "Participants can submit once the tournament is finished.";
  }
  if (input.eventStatus != null) {
    const sections = input.eventTournamentStatuses ?? [];
    if (sections.length === 0) {
      return (FEEDBACK_TERMINAL_EVENT_STATUSES as readonly string[]).includes(input.eventStatus)
        ? null
        : "Participants can submit once the event is completed.";
    }
    if (
      sections.some(
        (status) => !(FEEDBACK_TERMINAL_TOURNAMENT_STATUSES as readonly string[]).includes(status),
      )
    ) {
      return "All tournaments in the event must finish before feedback opens.";
    }
  }
  return null;
}
