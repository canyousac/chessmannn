/**
 * Server-only resolution of what an Arbiter may see in the canonical
 * Tournaments workspace.
 *
 * There is exactly one access model (the event-aware one already in the
 * database): an Arbiter reaches a tournament through a direct assignment OR
 * through an assignment to the event the tournament belongs to RIGHT NOW.
 * Nothing here is a second permission model and nothing is copied: the event
 * relationship is read live, so attaching or detaching a tournament changes
 * access immediately.
 *
 * Staff (owner / admin / member) get `null` — their existing organization-wide
 * scope is untouched.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { ownArbiterRecordIds } from "./arbiter-identity";
import { resolveAcademyMembership, resolveMembershipInOrganization } from "./academy.functions";
import {
  effectiveOrbiterStatus,
  type OrbiterAccessStatus,
  type OrbiterPermission,
} from "./academy-authorization";
import { mergeOrbiterAccessRecords } from "./orbiter-event-access";
import { orbiterOpenableEventIds } from "./event-access";

interface AuthContext {
  supabase: SupabaseClient;
  userId: string;
}

export interface OrbiterScopeTournament {
  id: string;
  name: string;
  slug: string;
  status: string;
  /** The event this tournament belongs to right now; NULL = standalone. */
  eventId: string | null;
  permissions: OrbiterPermission[];
  expiresAt: string | null;
}

export interface OrbiterScope {
  academyId: string;
  academyName: string;
  /** Live, permitted tournaments only — never the academy's full list. */
  tournaments: OrbiterScopeTournament[];
  /** Events the Arbiter is assigned to. */
  assignedEventIds: string[];
  /** Events the Arbiter may open: explicit live event-level grants only. */
  visibleEventIds: string[];
}

interface RawScopeRow {
  tournament_id: string | null;
  event_id: string | null;
  status: OrbiterAccessStatus;
  expires_at: string | null;
  orbiter_permissions: { permission: OrbiterPermission }[] | null;
}

/**
 * `null` when the caller is not an Arbiter (staff keep the existing scope).
 * A suspended Arbiter gets an EMPTY scope, never an unrestricted one.
 */
export async function resolveOrbiterScope(context: AuthContext): Promise<OrbiterScope | null> {
  const membership = await resolveAcademyMembership(context);
  if (!membership || membership.role !== "orbiter") return null;
  return scopeForMembership(context, membership);
}

/**
 * The caller's standing in ONE organization (the record's host), never their
 * oldest membership elsewhere:
 * - `{ kind: "staff" }` — owner/admin/member there; organization-wide scope.
 * - `{ kind: "orbiter", scope }` — Arbiter there; narrowed to live grants.
 * - `{ kind: "none" }` — no membership there; only explicit live
 *   cross-organization grants (checked by the caller) may reach the record.
 */
export type OrganizationStanding =
  { kind: "staff" } | { kind: "orbiter"; scope: OrbiterScope } | { kind: "none" };

export async function resolveStandingInOrganization(
  context: AuthContext,
  organizationId: string,
): Promise<OrganizationStanding> {
  const membership = await resolveMembershipInOrganization(context, organizationId);
  if (!membership || membership.academyId !== organizationId) return { kind: "none" };
  if (membership.role !== "orbiter") {
    // A suspended staff member keeps no access; treat as no standing.
    return membership.status === "active" ? { kind: "staff" } : { kind: "none" };
  }
  return { kind: "orbiter", scope: await scopeForMembership(context, membership) };
}

async function scopeForMembership(
  context: AuthContext,
  membership: { academyId: string; academyName: string; status: string },
): Promise<OrbiterScope> {
  const empty: OrbiterScope = {
    academyId: membership.academyId,
    academyName: membership.academyName,
    tournaments: [],
    assignedEventIds: [],
    visibleEventIds: [],
  };
  if (membership.status !== "active") return empty;

  // Two reads whatever the number of assignments, cached for the burst of
  // parallel queries one screen makes.
  const recordIds = await ownArbiterRecordIds(context.supabase, context.userId);
  if (recordIds.length === 0) return empty;
  return (async () => {
    const { data, error } = await context.supabase
      .from("orbiter_tournament_access")
      .select("tournament_id, event_id, status, expires_at, orbiter_permissions(permission)")
      .eq("organization_id", membership.academyId)
      .in("user_id", recordIds);
    if (error) throw new Error(error.message);

    const rows = (data ?? []) as unknown as RawScopeRow[];
    const live = rows.filter(
      (row) =>
        effectiveOrbiterStatus({ status: row.status, expiresAt: row.expires_at }) === "active",
    );
    const directIds = [
      ...new Set(live.map((r) => r.tournament_id).filter((id): id is string => Boolean(id))),
    ];
    const eventIds = [
      ...new Set(live.map((r) => r.event_id).filter((id): id is string => Boolean(id))),
    ];
    if (directIds.length === 0 && eventIds.length === 0) return empty;

    const filters: string[] = [];
    if (directIds.length > 0) filters.push(`id.in.(${directIds.join(",")})`);
    if (eventIds.length > 0) filters.push(`event_id.in.(${eventIds.join(",")})`);
    const { data: tData, error: tError } = await context.supabase
      .from("tournaments")
      .select("id, name, slug, status, event_id")
      // Academy isolation, repeated in code: an assignment can only ever
      // surface a tournament owned by the Arbiter's own academy.
      .eq("organization_id", membership.academyId)
      .or(filters.join(","));
    if (tError) throw new Error(tError.message);

    const tournamentRows = (tData ?? []) as unknown as {
      id: string;
      name: string;
      slug: string;
      status: string;
      event_id: string | null;
    }[];

    const tournaments = tournamentRows
      .map((tournament) => {
        const contributing = live.filter(
          (row) =>
            row.tournament_id === tournament.id ||
            (row.event_id !== null && row.event_id === tournament.event_id),
        );
        const merged = mergeOrbiterAccessRecords(
          contributing.map((row) => ({
            status: row.status,
            expiresAt: row.expires_at,
            permissions: (row.orbiter_permissions ?? []).map((p) => p.permission),
          })),
        );
        return {
          id: tournament.id,
          name: tournament.name,
          slug: tournament.slug,
          status: tournament.status,
          eventId: tournament.event_id,
          permissions: merged?.permissions ?? [],
          expiresAt: merged?.expiresAt ?? null,
        };
      })
      .filter(
        (t) =>
          t.permissions.length > 0 &&
          effectiveOrbiterStatus({ status: "active", expiresAt: t.expiresAt }) === "active",
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    // Only explicit, live EVENT-level grants open an event shell; a
    // tournament grant never adds its parent event.
    const visible = orbiterOpenableEventIds(live);

    return {
      academyId: membership.academyId,
      academyName: membership.academyName,
      tournaments,
      assignedEventIds: eventIds,
      visibleEventIds: [...visible],
    };
  })();
}

export function scopeTournamentIds(scope: OrbiterScope): string[] {
  return scope.tournaments.map((t) => t.id);
}

export function scopeAllowsTournament(scope: OrbiterScope, tournamentId: string): boolean {
  return scope.tournaments.some((t) => t.id === tournamentId);
}

export function scopeAllowsEvent(scope: OrbiterScope, eventId: string): boolean {
  return scope.visibleEventIds.includes(eventId);
}
