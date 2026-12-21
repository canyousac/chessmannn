/**
 * Event-aware Arbiter access model (pure, no I/O).
 *
 * The database migration 20260876000000_orbiter_event_access.sql made ONE
 * assignment row target either a tournament or a whole event, and resolves
 * event-derived tournament access at read time through `tournaments.event_id`.
 * This module is the TypeScript mirror of exactly that rule set, so the server
 * guards, the Arbiter workspace and the admin UI all agree without a second
 * permission model and without duplicating assignments per tournament.
 *
 * Nothing here decides authorization on its own: it shapes rows the server has
 * already read under RLS with the caller's own client.
 */

import {
  effectiveOrbiterStatus,
  type OrbiterAccessRecord,
  type OrbiterAccessStatus,
  type OrbiterPermission,
} from "./academy-authorization";

export type AccessTargetKind = "event" | "tournament";

/** Every assignment carries exactly one target; this is its stable identity. */
export interface AccessTargetRef {
  tournamentId?: string | null;
  eventId?: string | null;
}

export function targetKindOf(target: AccessTargetRef): AccessTargetKind | null {
  const hasEvent = Boolean(target.eventId);
  const hasTournament = Boolean(target.tournamentId);
  if (hasEvent === hasTournament) return null; // none or both = invalid
  return hasEvent ? "event" : "tournament";
}

/** Stable key for drafts/diffing. `null` when the target is invalid. */
export function targetKey(target: AccessTargetRef): string | null {
  const kind = targetKindOf(target);
  if (!kind) return null;
  return kind === "event" ? `event:${target.eventId}` : `tournament:${target.tournamentId}`;
}

/* -------------------------------------------------------------------------- */
/* Selector grouping                                                          */
/* -------------------------------------------------------------------------- */

export interface AccessEventOption {
  id: string;
  name: string;
  /** Tournaments CURRENTLY attached to this event. */
  tournamentCount: number;
}

export interface AccessTournamentOption {
  id: string;
  name: string;
  academyId: string;
  eventId: string | null;
}

export interface GroupedAccessOptions {
  events: AccessEventOption[];
  /** Only tournaments that belong to no event of this academy. */
  standalone: AccessTournamentOption[];
}

/**
 * Splits the academy's records into EVENTS and STANDALONE TOURNAMENTS.
 * A tournament attached to a listed event is NEVER repeated as standalone —
 * selecting the event already covers it.
 */
export function groupAccessOptions(
  events: readonly { id: string; name: string }[],
  tournaments: readonly AccessTournamentOption[],
): GroupedAccessOptions {
  const eventIds = new Set(events.map((event) => event.id));
  const countByEvent = new Map<string, number>();
  for (const tournament of tournaments) {
    if (tournament.eventId && eventIds.has(tournament.eventId)) {
      countByEvent.set(tournament.eventId, (countByEvent.get(tournament.eventId) ?? 0) + 1);
    }
  }
  return {
    events: events
      .map((event) => ({
        id: event.id,
        name: event.name,
        tournamentCount: countByEvent.get(event.id) ?? 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    standalone: tournaments
      .filter((tournament) => !tournament.eventId || !eventIds.has(tournament.eventId))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/* -------------------------------------------------------------------------- */
/* Read-time access resolution                                                */
/* -------------------------------------------------------------------------- */

/**
 * The tournaments an assignment set currently reaches: direct targets plus
 * every tournament CURRENTLY attached to an assigned event. Detaching,
 * attaching or moving a tournament therefore changes access immediately,
 * because the relation — not a copied row — is the source of truth.
 */
export function resolveAccessibleTournamentIds(
  assignments: readonly AccessTargetRef[],
  tournaments: readonly { id: string; eventId: string | null }[],
): Set<string> {
  const assignedEvents = new Set(
    assignments.map((a) => a.eventId).filter((id): id is string => Boolean(id)),
  );
  const accessible = new Set(
    assignments.map((a) => a.tournamentId).filter((id): id is string => Boolean(id)),
  );
  for (const tournament of tournaments) {
    if (tournament.eventId && assignedEvents.has(tournament.eventId)) accessible.add(tournament.id);
  }
  return accessible;
}

/**
 * Collapses every assignment that reaches ONE tournament (its own row and/or
 * its event's row) into a single access record:
 *   * any live contributor -> active, permissions are the union, expiry is the
 *     latest of the live contributors (null = never expires, so it wins);
 *   * no live contributor -> the most informative dead record, so the denial
 *     message still says "expired" / "revoked" rather than "not assigned".
 */
export function mergeOrbiterAccessRecords(
  records: readonly OrbiterAccessRecord[],
  now: Date = new Date(),
): OrbiterAccessRecord | null {
  if (records.length === 0) return null;
  const live = records.filter((record) => effectiveOrbiterStatus(record, now) === "active");
  if (live.length === 0) {
    const expired = records.find((record) => effectiveOrbiterStatus(record, now) === "expired");
    return expired ?? records[0]!;
  }
  const permissions = new Set<OrbiterPermission>();
  let expiresAt: string | null = live[0]!.expiresAt;
  for (const record of live) {
    for (const permission of record.permissions) permissions.add(permission);
    if (record.expiresAt === null) expiresAt = null;
    else if (expiresAt !== null && new Date(record.expiresAt) > new Date(expiresAt)) {
      expiresAt = record.expiresAt;
    }
  }
  return { status: "active", expiresAt, permissions: [...permissions] };
}

/* -------------------------------------------------------------------------- */
/* Display                                                                    */
/* -------------------------------------------------------------------------- */

export interface AccessAssignmentSummary extends AccessTargetRef {
  status: OrbiterAccessStatus;
  expiresAt: string | null;
  /** Display name of the assignment's target. */
  name: string | null;
}

export interface AccessLine {
  /** Event or tournament name. */
  label: string;
  /** "3 tournaments" for events; null for standalone tournaments. */
  detail: string | null;
  kind: AccessTargetKind;
}

export function tournamentCountLabel(count: number): string {
  return `${count} tournament${count === 1 ? "" : "s"}`;
}

/**
 * The Access column / panel content for ONE row, derived from live assignments
 * only. Academy staff are described by their role, never by assignments.
 */
export function describeOrbiterAccess(
  assignments: readonly AccessAssignmentSummary[],
  options: {
    /** Tournament counts per event id, from the academy's own records. */
    tournamentCountByEvent?: Map<string, number>;
    now?: Date;
  } = {},
): AccessLine[] {
  const now = options.now ?? new Date();
  const lines: AccessLine[] = [];
  for (const assignment of assignments) {
    if (effectiveOrbiterStatus(assignment, now) !== "active") continue;
    const kind = targetKindOf(assignment);
    if (!kind) continue;
    if (kind === "event") {
      const count = options.tournamentCountByEvent?.get(assignment.eventId!) ?? 0;
      lines.push({
        kind,
        label: assignment.name ?? "Event",
        detail: tournamentCountLabel(count),
      });
    } else {
      lines.push({ kind, label: assignment.name ?? "Tournament", detail: null });
    }
  }
  return lines;
}

export const NO_ACCESS_LABEL = "No access";
export const FULL_ACCESS_LABEL = "All academy events";
