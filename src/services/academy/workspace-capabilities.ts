/**
 * Pure capability model for the CANONICAL Tournaments/Events workspace.
 *
 * The Arbiter uses the same pages as owners and admins. What differs is which
 * controls those pages offer, and that is decided here from the permissions the
 * server already resolved (`resolveOrbiterScope` / `authorizeTournamentOperation`).
 *
 * This is presentation only. It NEVER grants anything: hiding a control is a
 * convenience, the server re-checks every read and every mutation.
 */

import type { AcademyRole, OrbiterPermission } from "./academy-authorization";

export const TOURNAMENT_TAB_KEYS = [
  "players",
  "rounds",
  "standings",
  "playoff",
  "final-results",
] as const;

export type TournamentTabKey = (typeof TOURNAMENT_TAB_KEYS)[number];

/** Each canonical tab maps onto one EXISTING Arbiter permission. */
export const TOURNAMENT_TAB_PERMISSION: Record<TournamentTabKey, OrbiterPermission> = {
  players: "players",
  rounds: "rounds",
  standings: "standings",
  playoff: "playoff",
  "final-results": "results",
};

export interface WorkspaceAccessTournament {
  id: string;
  slug: string;
  eventId: string | null;
  permissions: OrbiterPermission[];
}

export interface WorkspaceAccessView {
  role: AcademyRole | null;
  /** Arbiters only; staff keep their organization-wide scope. */
  tournaments: WorkspaceAccessTournament[];
  /** Events an Arbiter may open (assigned events + parents of direct grants). */
  eventIds: string[];
  /** Arbiter grants in OTHER organizations, whatever the home role. */
  assignedTournaments?: WorkspaceAccessTournament[];
  /** Events in other organizations reached through an event-level grant. */
  assignedEventIds?: string[];
}

export const EMPTY_WORKSPACE_ACCESS: WorkspaceAccessView = {
  role: null,
  tournaments: [],
  eventIds: [],
  assignedTournaments: [],
  assignedEventIds: [],
};

function findAssignedTournament(
  view: WorkspaceAccessView,
  ref: { id?: string | null; slug?: string | null },
): WorkspaceAccessTournament | null {
  return (
    (view.assignedTournaments ?? []).find(
      (t) => (ref.id && t.id === ref.id) || (ref.slug && t.slug === ref.slug),
    ) ?? null
  );
}

/**
 * Structural controls for ONE tournament: never for a tournament reached
 * through a cross-organization Arbiter grant, whatever the home role.
 */
export function canManageTournament(
  view: WorkspaceAccessView,
  ref: { id?: string | null; slug?: string | null },
): boolean {
  return canManageStructure(view) && !findAssignedTournament(view, ref);
}

/** Structural controls for ONE event (never for a cross-org assigned event). */
export function canManageEvent(view: WorkspaceAccessView, eventId: string): boolean {
  return canManageStructure(view) && !(view.assignedEventIds ?? []).includes(eventId);
}

export function isOrbiterView(view: WorkspaceAccessView): boolean {
  return view.role === "orbiter";
}

/** Badge only: these IDs are resolved from live event-level grants, not membership. */
export function hasOrbiterEventGrant(view: WorkspaceAccessView, eventId: string): boolean {
  return view.eventIds.includes(eventId) || (view.assignedEventIds ?? []).includes(eventId);
}

/**
 * Badge only: tournaments reached through a live Arbiter grant — a direct
 * tournament grant (including legacy rows that predate event-level grants) or
 * an event grant covering it. Staff home-academy tournaments never qualify;
 * cross-organization grants qualify whatever the home role.
 */
export function orbiterGrantTournamentIds(view: WorkspaceAccessView): string[] {
  const ids = new Set((view.assignedTournaments ?? []).map((t) => t.id));
  if (isOrbiterView(view)) for (const t of view.tournaments) ids.add(t.id);
  return [...ids];
}

/**
 * Structural operations — settings, edit, archive, restore, permanent delete,
 * attach/detach event, registration and payment administration, creating
 * tournaments or events. Arbiters never hold these in the existing model, so
 * the canonical pages hide them rather than offering a control that 403s.
 */
export function canManageStructure(view: WorkspaceAccessView): boolean {
  return !isOrbiterView(view);
}

export function findAccessTournament(
  view: WorkspaceAccessView,
  ref: { id?: string | null; slug?: string | null },
): WorkspaceAccessTournament | null {
  return (
    view.tournaments.find(
      (t) => (ref.id && t.id === ref.id) || (ref.slug && t.slug === ref.slug),
    ) ?? null
  );
}

/** `null` = unrestricted (staff). Otherwise the permissions for THIS tournament. */
export function tournamentPermissions(
  view: WorkspaceAccessView,
  ref: { id?: string | null; slug?: string | null },
): OrbiterPermission[] | null {
  const assigned = findAssignedTournament(view, ref);
  if (assigned) return assigned.permissions;
  if (!isOrbiterView(view)) return null;
  return findAccessTournament(view, ref)?.permissions ?? [];
}

/** Filters the canonical tab list; staff keep every tab. */
export function visibleTournamentTabs<T extends TournamentTabKey>(
  tabs: readonly T[],
  permissions: OrbiterPermission[] | null,
): T[] {
  if (permissions === null) return [...tabs];
  const granted = new Set(permissions);
  return tabs.filter((tab) => {
    // Check-in is presented inside Players. Either permission may therefore
    // expose that one destination; server operations keep their existing,
    // independent permission checks.
    if (tab === "players") return granted.has("players") || granted.has("checkin");
    return granted.has(TOURNAMENT_TAB_PERMISSION[tab]);
  });
}

/** Staff may open every event; an Arbiter only the ones their access reaches. */
export function canOpenEvent(view: WorkspaceAccessView, eventId: string): boolean {
  if ((view.assignedEventIds ?? []).includes(eventId)) return true;
  if (!isOrbiterView(view)) return true;
  return view.eventIds.includes(eventId);
}
