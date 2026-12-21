// Event Registration Center — pure aggregation helpers (Phase 2).
//
// The event view NEVER re-implements registration or payment rules: it sums
// the per-tournament numbers produced by the existing registration and payment
// services. Everything here is deterministic and side-effect free so it can be
// unit-tested without a database.

import type {
  RegistrationFormStatus,
  RegistrationStatus,
} from "@/services/registration/registration.types";

/** One registration-enabled tournament inside an event. */
export interface EventCenterTournament {
  tournament_id: string;
  name: string;
  slug: string;
  /** Short category label — the tournament's existing registration code. */
  category: string | null;
  form_status: RegistrationFormStatus;
  capacity: number | null;
  entry_fee: number;
  currency: string;
  registrations: number;
  pending: number;
  approved: number;
  waitlisted: number;
  collected: number;
}

export interface EventCenterTotals {
  tournaments: number;
  registrations: number;
  pending: number;
  approved: number;
  waitlisted: number;
  collected: number;
  currency: string;
  /** Open when at least one child registration form is published. */
  open: boolean;
}

export interface EventCenterRecentRegistration {
  id: string;
  full_name: string;
  tournament_id: string;
  tournament_name: string;
  tournament_slug: string;
  registration_number: string | null;
  status: RegistrationStatus;
  payment_status: string | null;
  submitted_at: string;
}

/**
 * Counters for one tournament, derived from its existing registration rows.
 * Mirrors the statuses the tournament Registration Center already uses.
 */
export function countRegistrationStatuses(
  statuses: readonly RegistrationStatus[],
): Pick<EventCenterTournament, "registrations" | "pending" | "approved" | "waitlisted"> {
  let pending = 0;
  let approved = 0;
  let waitlisted = 0;
  for (const status of statuses) {
    if (status === "pending" || status === "payment_pending") pending += 1;
    else if (status === "approved" || status === "checked_in") approved += 1;
    else if (status === "waitlisted") waitlisted += 1;
  }
  return { registrations: statuses.length, pending, approved, waitlisted };
}

/** Only registration-enabled tournaments participate in the event view. */
export function enabledEventTournaments(
  tournaments: readonly EventCenterTournament[],
): EventCenterTournament[] {
  return tournaments.filter((row) => row.form_status !== "draft");
}

export function summarizeEventCenter(
  tournaments: readonly EventCenterTournament[],
): EventCenterTotals {
  return tournaments.reduce<EventCenterTotals>(
    (acc, row) => ({
      tournaments: acc.tournaments + 1,
      registrations: acc.registrations + row.registrations,
      pending: acc.pending + row.pending,
      approved: acc.approved + row.approved,
      waitlisted: acc.waitlisted + row.waitlisted,
      collected: acc.collected + row.collected,
      currency: row.currency || acc.currency,
      open: acc.open || row.form_status === "published",
    }),
    {
      tournaments: 0,
      registrations: 0,
      pending: 0,
      approved: 0,
      waitlisted: 0,
      collected: 0,
      currency: "INR",
      open: false,
    },
  );
}

/**
 * One event-level submission as the organizer sees it: the player registered
 * once and the submission fanned out into ordinary tournament-scoped
 * registrations, linked back by `parent_registration_id`.
 *
 * Nothing is recomputed here — every status, reference and payment status is
 * the canonical value already stored on the child registration rows.
 */
export interface EventCenterSubmissionEntry {
  registration_id: string;
  tournament_name: string;
  tournament_slug: string;
  registration_number: string | null;
  status: RegistrationStatus;
  payment_status: string | null;
}

export interface EventCenterSubmission {
  parent_registration_id: string;
  full_name: string;
  submitted_at: string;
  entries: EventCenterSubmissionEntry[];
}

/**
 * Groups the child registrations of event-level submissions by their parent.
 * Standalone tournament registrations (no parent) are ignored: they already
 * appear in the per-tournament lists and the tournament inbox.
 */
export function groupEventSubmissions(
  rows: readonly (EventCenterRecentRegistration & { parent_registration_id: string | null })[],
): EventCenterSubmission[] {
  const byParent = new Map<string, EventCenterSubmission>();
  for (const row of rows) {
    const parent = row.parent_registration_id;
    if (!parent) continue;
    const group = byParent.get(parent) ?? {
      parent_registration_id: parent,
      full_name: row.full_name,
      submitted_at: row.submitted_at,
      entries: [],
    };
    // Keep the earliest submission timestamp of the fan-out as the submission date.
    if (Date.parse(row.submitted_at) < Date.parse(group.submitted_at)) {
      group.submitted_at = row.submitted_at;
    }
    group.entries.push({
      registration_id: row.id,
      tournament_name: row.tournament_name,
      tournament_slug: row.tournament_slug,
      registration_number: row.registration_number,
      status: row.status,
      payment_status: row.payment_status,
    });
    byParent.set(parent, group);
  }
  return [...byParent.values()]
    .map((group) => ({
      ...group,
      entries: [...group.entries].sort((a, b) =>
        a.tournament_name.localeCompare(b.tournament_name),
      ),
    }))
    .sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at));
}
