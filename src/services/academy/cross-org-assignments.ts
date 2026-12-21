/**
 * Pure model for cross-organization Arbiter assignments.
 *
 * A user can own one organization AND be an Arbiter in another. Their primary
 * membership decides the home workspace; everything they reach in OTHER
 * organizations comes from their own live `orbiter_tournament_access` grants,
 * resolved with the SAME event-aware rule the database uses
 * (`orbiter_has_tournament_access`): a direct tournament grant, or a grant on
 * the event the tournament belongs to right now. Event rows are only exposed
 * through an EVENT grant (mirrors `orbiter_has_event_access`) — a
 * tournament-only grant never surfaces its parent event or siblings.
 *
 * Presentation-only: nothing here authorizes a read or a mutation.
 */
import {
  ORBITER_PERMISSION_LABELS,
  effectiveOrbiterStatus,
  type OrbiterAccessStatus,
  type OrbiterPermission,
} from "./academy-authorization";
import { mergeOrbiterAccessRecords } from "./orbiter-event-access";

export interface AssignmentInfo {
  hostOrganizationId: string;
  hostName: string;
  permissions: OrbiterPermission[];
}

export interface CrossOrgGrantRow {
  organization_id: string;
  tournament_id: string | null;
  event_id: string | null;
  status: OrbiterAccessStatus;
  expires_at: string | null;
  orbiter_permissions: { permission: OrbiterPermission }[] | null;
}

export interface GrantTournamentRef {
  id: string;
  organization_id: string;
  event_id: string | null;
}

export const HOST_FALLBACK_NAME = "Host organization";

/** Live grants in organizations other than the caller's home organization. */
export function liveCrossOrgGrants(
  rows: readonly CrossOrgGrantRow[],
  homeOrganizationId: string | null,
  now: Date = new Date(),
): CrossOrgGrantRow[] {
  return rows.filter(
    (row) =>
      row.organization_id !== homeOrganizationId &&
      (row.orbiter_permissions ?? []).length > 0 &&
      effectiveOrbiterStatus({ status: row.status, expiresAt: row.expires_at }, now) === "active",
  );
}

export function grantTargets(grants: readonly CrossOrgGrantRow[]) {
  const tournamentIds = new Set<string>();
  const eventIds = new Set<string>();
  const organizationIds = new Set<string>();
  for (const g of grants) {
    organizationIds.add(g.organization_id);
    if (g.tournament_id) tournamentIds.add(g.tournament_id);
    if (g.event_id) eventIds.add(g.event_id);
  }
  return {
    tournamentIds: [...tournamentIds],
    eventIds: [...eventIds],
    organizationIds: [...organizationIds],
  };
}

/** Per-tournament merged permissions; drops tournaments no live grant reaches. */
export function assignedTournamentAccess(
  grants: readonly CrossOrgGrantRow[],
  tournaments: readonly GrantTournamentRef[],
  hostNames: ReadonlyMap<string, string>,
  now: Date = new Date(),
): Map<string, AssignmentInfo> {
  const result = new Map<string, AssignmentInfo>();
  for (const t of tournaments) {
    const contributing = grants.filter(
      (g) =>
        g.organization_id === t.organization_id &&
        (g.tournament_id === t.id || (g.event_id !== null && g.event_id === t.event_id)),
    );
    const merged = mergeOrbiterAccessRecords(
      contributing.map((g) => ({
        status: g.status,
        expiresAt: g.expires_at,
        permissions: (g.orbiter_permissions ?? []).map((p) => p.permission),
      })),
      now,
    );
    if (!merged || merged.status !== "active" || merged.permissions.length === 0) continue;
    result.set(t.id, {
      hostOrganizationId: t.organization_id,
      hostName: hostNames.get(t.organization_id) ?? HOST_FALLBACK_NAME,
      permissions: merged.permissions,
    });
  }
  return result;
}

/** Events exposed ONLY through an event-level grant. */
export function assignedEventAccess(
  grants: readonly CrossOrgGrantRow[],
  events: readonly { id: string; organization_id: string }[],
  hostNames: ReadonlyMap<string, string>,
): Map<string, AssignmentInfo> {
  const result = new Map<string, AssignmentInfo>();
  for (const ev of events) {
    const contributing = grants.filter(
      (g) => g.event_id === ev.id && g.organization_id === ev.organization_id,
    );
    if (contributing.length === 0) continue;
    const permissions = new Set<OrbiterPermission>();
    for (const g of contributing) {
      for (const p of g.orbiter_permissions ?? []) permissions.add(p.permission);
    }
    result.set(ev.id, {
      hostOrganizationId: ev.organization_id,
      hostName: hostNames.get(ev.organization_id) ?? HOST_FALLBACK_NAME,
      permissions: [...permissions],
    });
  }
  return result;
}

export type OwnershipFilter = "all" | "mine" | "assigned";
export const OWNERSHIP_FILTERS: OwnershipFilter[] = ["all", "mine", "assigned"];
export const OWNERSHIP_FILTER_LABELS: Record<OwnershipFilter, string> = {
  all: "All",
  mine: "My tournaments",
  assigned: "Assigned to me",
};

export function matchesOwnership(
  record: { assignment?: AssignmentInfo | null },
  filter: OwnershipFilter,
): boolean {
  if (filter === "all") return true;
  const assigned = Boolean(record.assignment);
  return filter === "assigned" ? assigned : !assigned;
}

export function permissionSummary(permissions: readonly OrbiterPermission[]): string {
  return permissions.map((p) => ORBITER_PERMISSION_LABELS[p] ?? p).join(", ");
}
