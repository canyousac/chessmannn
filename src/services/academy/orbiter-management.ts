/**
 * Pure orbiter-management model for Admin -> Staff & Arbiters. No I/O, so both
 * the server functions and the UI validate with exactly the same rules.
 * Mirrors the SQL RPCs added in 20260839000000_academy_orbiter_management.sql.
 */

import {
  ORBITER_PERMISSIONS,
  effectiveOrbiterStatus,
  isAcademyAdmin,
  type AcademyRole,
  type OrbiterAccessStatus,
  type OrbiterPermission,
} from "./academy-authorization";
import { targetKey, targetKindOf } from "./orbiter-event-access";

export interface AssignmentDraft {
  /** Set for a direct tournament assignment; null/undefined for an event one. */
  tournamentId?: string | null;
  /** Set for an event assignment — access follows the event's tournaments. */
  eventId?: string | null;
  permissions: OrbiterPermission[];
  /** ISO timestamp; null = no expiry (permanent operator access). */
  expiresAt: string | null;
}

export interface TournamentOption {
  id: string;
  name: string;
  academyId: string;
  /** Event this tournament currently belongs to, if any. */
  eventId?: string | null;
}

export interface EventOption {
  id: string;
  name: string;
  academyId: string;
}

/** Rows an admin may act on as an orbiter. Owners/admins/members are excluded. */
export function isManageableAsOrbiter(role: AcademyRole | null | undefined): boolean {
  return role === "orbiter";
}

/** Guards the UI and the server against demoting academy staff into arbiters. */
export function canConvertToOrbiter(existingRole: AcademyRole | null | undefined): boolean {
  if (existingRole == null) return true;
  return existingRole === "orbiter";
}

export function isValidPermission(value: string): value is OrbiterPermission {
  return (ORBITER_PERMISSIONS as readonly string[]).includes(value);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

/**
 * Validates the assignment set of a create/edit submission. An empty set is
 * allowed on edit (it revokes everything) but never on create.
 */
export function validateAssignments(
  assignments: AssignmentDraft[],
  options: { requireAtLeastOne?: boolean; now?: Date } = {},
): ValidationResult {
  const now = options.now ?? new Date();
  const errors: string[] = [];
  if (options.requireAtLeastOne && assignments.length === 0) {
    errors.push("Assign at least one tournament.");
  }
  const seen = new Set<string>();
  for (const assignment of assignments) {
    const key = targetKey(assignment);
    if (key === null) {
      errors.push("Each assignment must target exactly one event or one tournament.");
    } else {
      if (seen.has(key)) errors.push("The same tournament was assigned twice.");
      seen.add(key);
    }
    if (assignment.permissions.length === 0) {
      errors.push("Select at least one permission for every assigned tournament.");
    }
    if (assignment.permissions.some((p) => !isValidPermission(p))) {
      errors.push("Unknown permission requested.");
    }
    if (assignment.expiresAt !== null) {
      const time = new Date(assignment.expiresAt).getTime();
      if (Number.isNaN(time)) errors.push("Access expiry is not a valid date/time.");
      else if (time <= now.getTime()) errors.push("Access expiry must be in the future.");
    }
  }
  return { ok: errors.length === 0, errors: [...new Set(errors)] };
}

export function validateOrbiterInvite(
  input: { email: string; assignments: AssignmentDraft[] },
  now: Date = new Date(),
): ValidationResult {
  const errors: string[] = [];
  if (!EMAIL_RE.test(normalizeEmail(input.email))) errors.push("Enter a valid email address.");
  const assignments = validateAssignments(input.assignments, { requireAtLeastOne: true, now });
  return { ok: errors.length === 0 && assignments.ok, errors: [...errors, ...assignments.errors] };
}

/**
 * Academy isolation, enforced again in TypeScript before any write reaches the
 * database (the SQL RPC repeats the same check as the real boundary).
 */
export function findForeignTournaments(
  assignments: AssignmentDraft[],
  academyTournaments: TournamentOption[],
  academyId: string,
): string[] {
  const allowed = new Set(
    academyTournaments.filter((t) => t.academyId === academyId).map((t) => t.id),
  );
  return assignments
    .map((a) => a.tournamentId)
    .filter((id): id is string => Boolean(id) && !allowed.has(id as string));
}

/** Same isolation rule for event targets: an event of another academy is refused. */
export function findForeignEvents(
  assignments: AssignmentDraft[],
  academyEvents: EventOption[],
  academyId: string,
): string[] {
  const allowed = new Set(academyEvents.filter((e) => e.academyId === academyId).map((e) => e.id));
  return assignments
    .map((a) => a.eventId)
    .filter((id): id is string => Boolean(id) && !allowed.has(id as string));
}

export interface AssignmentPlan {
  upserts: AssignmentDraft[];
  /** Assignment ids to revoke — history is kept, never deleted. */
  revokeIds: string[];
}

/**
 * Diffs the submitted assignment set against what exists today. Anything the
 * admin removed is revoked rather than deleted.
 */
export function buildAssignmentPlan(
  existing: {
    id: string;
    tournamentId?: string | null;
    eventId?: string | null;
    status: OrbiterAccessStatus;
  }[],
  submitted: AssignmentDraft[],
): AssignmentPlan {
  // Keyed by target, so an event assignment never collides with — or silently
  // replaces — a direct tournament assignment to one of its tournaments.
  const keep = new Set(submitted.map((a) => targetKey(a)).filter((key) => key !== null));
  return {
    upserts: submitted,
    revokeIds: existing
      .filter((row) => {
        const key = targetKey(row);
        return key !== null && !keep.has(key) && row.status !== "revoked";
      })
      .map((row) => row.id),
  };
}

export interface RestoreDecision {
  allowed: boolean;
  requiresNewExpiry: boolean;
  reason?: string;
}

/**
 * Restoring must not silently reactivate an assignment whose expiry has already
 * passed: the admin has to confirm a new future expiry.
 */
export function decideRestore(
  current: { status: OrbiterAccessStatus; expiresAt: string | null },
  newExpiresAt: string | null,
  now: Date = new Date(),
): RestoreDecision {
  const stale =
    current.expiresAt !== null && new Date(current.expiresAt).getTime() <= now.getTime();
  if (newExpiresAt !== null) {
    const time = new Date(newExpiresAt).getTime();
    if (Number.isNaN(time)) {
      return { allowed: false, requiresNewExpiry: stale, reason: "Invalid expiry date/time." };
    }
    if (time <= now.getTime()) {
      return { allowed: false, requiresNewExpiry: true, reason: "Expiry must be in the future." };
    }
    return { allowed: true, requiresNewExpiry: false };
  }
  if (stale) {
    return {
      allowed: false,
      requiresNewExpiry: true,
      reason: "Set a new expiry to restore this expired assignment.",
    };
  }
  return { allowed: true, requiresNewExpiry: false };
}

export interface StaffRowSummary {
  liveTournaments: number;
  /** Soonest upcoming expiry across live assignments, or null. */
  nextExpiry: string | null;
  status: OrbiterAccessStatus | "staff" | "pending";
}

/** One-line summary for the staff table (WHERE / WHEN columns). */
export function summarizeStaffRow(
  role: AcademyRole,
  assignments: { status: OrbiterAccessStatus; expiresAt: string | null }[],
  options: { pending?: boolean; now?: Date } = {},
): StaffRowSummary {
  const now = options.now ?? new Date();
  if (isAcademyAdmin(role) || role === "member") {
    return { liveTournaments: 0, nextExpiry: null, status: "staff" };
  }
  const live = assignments.filter(
    (a) => effectiveOrbiterStatus({ status: a.status, expiresAt: a.expiresAt }, now) === "active",
  );
  const nextExpiry = live
    .map((a) => a.expiresAt)
    .filter((value): value is string => Boolean(value))
    .sort()[0];
  let status: StaffRowSummary["status"];
  if (options.pending) status = "pending";
  else if (live.length > 0) status = "active";
  else if (assignments.some((a) => a.status === "revoked")) status = "revoked";
  else if (assignments.length > 0) status = "expired";
  else status = "revoked";
  return { liveTournaments: live.length, nextExpiry: nextExpiry ?? null, status };
}

export interface RpcAssignment {
  tournament_id?: string;
  event_id?: string;
  expires_at: string | null;
  permissions: OrbiterPermission[];
}

/**
 * Serializes drafts for the SQL RPC payload (snake_case, as SQL expects).
 * Exactly one of `tournament_id` / `event_id` is emitted per row, matching the
 * check constraint on `orbiter_tournament_access`.
 */
export function toRpcAssignments(assignments: AssignmentDraft[]): RpcAssignment[] {
  return assignments.map((a) => {
    const base = { expires_at: a.expiresAt, permissions: a.permissions };
    return targetKindOf(a) === "event"
      ? { ...base, event_id: a.eventId! }
      : { ...base, tournament_id: a.tournamentId! };
  });
}
