/**
 * Pure Arbiter-workspace model: module <-> permission mapping, navigation
 * derivation, landing decisions. No I/O, so the UI and the server functions
 * agree on exactly one rule set, and everything here is unit-testable.
 *
 * This module NEVER decides authorization on its own: it only shapes what the
 * server already authorized (`authorizeTournamentAccess`,
 * `decideTournamentAccess`). Navigation is presentation, not a boundary.
 */

import {
  ORBITER_PERMISSIONS,
  ORBITER_PERMISSION_LABELS,
  effectiveOrbiterStatus,
  type OrbiterAccessStatus,
  type OrbiterPermission,
} from "./academy-authorization";

/** URL segment for each existing permission. No new permission names. */
export const ORBITER_MODULE_SLUGS = {
  overview: "overview",
  players: "players",
  checkin: "check-in",
  rounds: "rounds",
  standings: "standings",
  playoff: "playoff",
  results: "results",
} as const satisfies Record<OrbiterPermission, string>;

export type OrbiterModuleSlug = (typeof ORBITER_MODULE_SLUGS)[OrbiterPermission];

export function moduleSlugFor(permission: OrbiterPermission): OrbiterModuleSlug {
  return ORBITER_MODULE_SLUGS[permission];
}

export function permissionForModuleSlug(slug: string): OrbiterPermission | null {
  const match = ORBITER_PERMISSIONS.find((p) => ORBITER_MODULE_SLUGS[p] === slug);
  return match ?? null;
}

export interface OrbiterNavItem {
  permission: OrbiterPermission;
  slug: OrbiterModuleSlug;
  label: string;
}

/**
 * Navigation for ONE tournament, derived from that tournament's permission set.
 * Switching tournaments therefore recalculates navigation from scratch.
 */
export function buildOrbiterNav(permissions: readonly OrbiterPermission[]): OrbiterNavItem[] {
  const granted = new Set(permissions);
  return ORBITER_PERMISSIONS.filter((p) => granted.has(p)).map((permission) => ({
    permission,
    slug: moduleSlugFor(permission),
    label: ORBITER_PERMISSION_LABELS[permission],
  }));
}

export interface OrbiterWorkspaceTournament {
  id: string;
  name: string;
  slug: string;
  status: string;
  /** The event this tournament belongs to right now; NULL = standalone. */
  eventId?: string | null;
  permissions: OrbiterPermission[];
  expiresAt: string | null;
  /** Stored status; expiry is applied separately by `liveOrbiterTournaments`. */
  accessStatus: OrbiterAccessStatus;
}

/** Drops revoked/expired assignments (wall-clock expiry included). */
export function liveOrbiterTournaments(
  tournaments: readonly OrbiterWorkspaceTournament[],
  now: Date = new Date(),
): OrbiterWorkspaceTournament[] {
  return tournaments.filter(
    (t) =>
      effectiveOrbiterStatus({ status: t.accessStatus, expiresAt: t.expiresAt }, now) ===
        "active" && t.permissions.length > 0,
  );
}

export function findWorkspaceTournament(
  tournaments: readonly OrbiterWorkspaceTournament[],
  tournamentId: string,
): OrbiterWorkspaceTournament | null {
  return tournaments.find((t) => t.id === tournamentId) ?? null;
}

export type OrbiterLanding =
  | { kind: "no_access" }
  | { kind: "tournament"; tournamentId: string; slug: OrbiterModuleSlug }
  | { kind: "select" };

/**
 * One live tournament opens directly; several show the authorized picker;
 * none shows the empty state (never the Admin dashboard).
 */
export function decideOrbiterLanding(
  tournaments: readonly OrbiterWorkspaceTournament[],
  now: Date = new Date(),
): OrbiterLanding {
  const live = liveOrbiterTournaments(tournaments, now);
  if (live.length === 0) return { kind: "no_access" };
  if (live.length > 1) return { kind: "select" };
  const only = live[0]!;
  const nav = buildOrbiterNav(only.permissions);
  const first = nav[0];
  if (!first) return { kind: "no_access" };
  return { kind: "tournament", tournamentId: only.id, slug: first.slug };
}

export type ModuleDenyReason =
  | "unknown_module"
  | "no_assignment"
  | "assignment_expired"
  | "assignment_revoked"
  | "missing_permission";

export type ModuleDecision =
  { allowed: true; permission: OrbiterPermission } | { allowed: false; reason: ModuleDenyReason };

/**
 * Client-side mirror of the server decision, used only to render the right
 * state without a round-trip. The server function still re-checks.
 */
export function decideOrbiterModule(
  tournament: OrbiterWorkspaceTournament | null,
  slug: string,
  now: Date = new Date(),
): ModuleDecision {
  const permission = permissionForModuleSlug(slug);
  if (!permission) return { allowed: false, reason: "unknown_module" };
  if (!tournament) return { allowed: false, reason: "no_assignment" };
  const status = effectiveOrbiterStatus(
    { status: tournament.accessStatus, expiresAt: tournament.expiresAt },
    now,
  );
  if (status === "revoked") return { allowed: false, reason: "assignment_revoked" };
  if (status === "expired") return { allowed: false, reason: "assignment_expired" };
  if (!tournament.permissions.includes(permission)) {
    return { allowed: false, reason: "missing_permission" };
  }
  return { allowed: true, permission };
}

export const ORBITER_MODULE_DENY_MESSAGES: Record<ModuleDenyReason, string> = {
  unknown_module: "That tournament function does not exist.",
  no_assignment: "You are not assigned to this tournament.",
  assignment_expired: "Your access to this tournament has expired.",
  assignment_revoked: "Your access to this tournament has been revoked.",
  missing_permission: "You do not have permission for this tournament function.",
};
