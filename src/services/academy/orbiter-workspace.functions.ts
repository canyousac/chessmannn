/**
 * Arbiter-facing workspace reads. Thin wrapper module: only imports and
 * server-function declarations.
 *
 * Authorization reuses the existing academy helpers — `resolveAcademyMembership`
 * and `authorizeTournamentAccess` (which mirrors the SQL helpers). Nothing here
 * trusts URL params, client state, or navigation.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  ACCESS_DENIED_MESSAGES,
  effectiveOrbiterStatus,
  type AcademyRole,
  type MemberStatus,
  type OrbiterAccessStatus,
  type OrbiterPermission,
} from "./academy-authorization";
import {
  authorizeTournamentAccess,
  loadOrbiterAccess,
  resolveAcademyMembership,
} from "./academy.functions";
import { resolveOrbiterScope } from "./orbiter-scope.server";
import { loadCrossOrgAssignments } from "./cross-org-assignments.server";
import { permissionForModuleSlug, type OrbiterWorkspaceTournament } from "./orbiter-workspace";
import { SELECT_COLS, type Tournament } from "@/services/tournament/tournaments.functions";
import { serverError } from "@/lib/server-error";

export interface OrbiterWorkspace {
  academyId: string;
  academyName: string;
  role: AcademyRole;
  status: MemberStatus;
  /** ONLY tournaments assigned to the caller; never the academy's full list. */
  tournaments: OrbiterWorkspaceTournament[];
  /** Events the caller may open (explicit live event-level grants only). */
  eventIds: string[];
  /** Arbiter grants in OTHER organizations (any home role). */
  assignedTournaments: {
    id: string;
    slug: string;
    eventId: string | null;
    permissions: OrbiterPermission[];
  }[];
  assignedEventIds: string[];
}

/**
 * The caller's own academy membership plus their assigned tournaments. Built
 * from `orbiter_tournament_access` for this user, so unassigned tournaments are
 * never fetched (not fetched-then-hidden).
 */
export const getMyOrbiterWorkspace = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OrbiterWorkspace> => {
    const membership = await resolveAcademyMembership(context);
    if (!membership || membership.status !== "active") {
      // No usable home organization: a user who only holds live Arbiter
      // grants elsewhere still gets those grants (and nothing more).
      const crossOrg = await loadCrossOrgAssignments(context, null);
      if (crossOrg.grants.length === 0) {
        throw serverError(`Forbidden: ${ACCESS_DENIED_MESSAGES.not_a_member}`, 403);
      }
      return {
        academyId: "",
        academyName: "",
        role: "orbiter",
        status: "active",
        tournaments: [],
        eventIds: [],
        assignedTournaments: crossOrg.tournamentRefs.map((t) => ({
          id: t.id,
          slug: t.slug,
          eventId: t.event_id,
          permissions: crossOrg.tournaments.get(t.id)?.permissions ?? [],
        })),
        assignedEventIds: [...crossOrg.events.keys()],
      };
    }
    const crossOrg = await loadCrossOrgAssignments(context, membership.academyId);
    const assignedTournaments = crossOrg.tournamentRefs.map((t) => ({
      id: t.id,
      slug: t.slug,
      eventId: t.event_id,
      permissions: crossOrg.tournaments.get(t.id)?.permissions ?? [],
    }));
    const assignedEventIds = [...crossOrg.events.keys()];
    if (membership.role !== "orbiter") {
      return {
        assignedTournaments,
        assignedEventIds,
        academyId: membership.academyId,
        academyName: membership.academyName,
        role: membership.role,
        status: membership.status,
        tournaments: [],
        eventIds: [],
      };
    }

    // One shared resolution of "what does this Arbiter reach right now":
    // direct assignments plus the events those assignments cover, read live.
    const scope = await resolveOrbiterScope(context);
    const tournaments: OrbiterWorkspaceTournament[] = (scope?.tournaments ?? []).map(
      (tournament) => ({
        id: tournament.id,
        name: tournament.name,
        slug: tournament.slug,
        status: tournament.status,
        eventId: tournament.eventId,
        permissions: tournament.permissions,
        expiresAt: tournament.expiresAt,
        accessStatus: "active" as OrbiterAccessStatus,
      }),
    );

    return {
      academyId: membership.academyId,
      academyName: membership.academyName,
      role: membership.role,
      status: membership.status,
      tournaments,
      eventIds: scope?.visibleEventIds ?? [],
      assignedTournaments,
      assignedEventIds,
    };
  });

export interface OrbiterModuleContext {
  tournament: Tournament;
  /** Permissions for THIS tournament only, straight from the database. */
  permissions: OrbiterPermission[];
  role: AcademyRole;
}

/**
 * Authorizes one module of one tournament and returns the data the reused
 * tournament panels need. This is the authoritative gate for every Arbiter
 * workspace route: a wrong tournament id, an unassigned tournament, an expired
 * or revoked assignment, or a missing permission all throw 403/404 here.
 */
export const getOrbiterTournamentModule = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ tournament_id: z.guid(), module: z.string().min(1) }).parse(data),
  )
  .handler(async ({ context, data }): Promise<OrbiterModuleContext> => {
    const permission = permissionForModuleSlug(data.module);
    if (!permission) throw serverError("Not found", 404);

    const { membership } = await authorizeTournamentAccess(context, data.tournament_id, permission);

    const { data: row, error } = await context.supabase
      .from("tournaments")
      .select(SELECT_COLS)
      .eq("id", data.tournament_id)
      .single();
    if (error) throw new Error(error.message);

    let permissions: OrbiterPermission[] = [];
    if (membership.role === "orbiter") {
      // Same merge the gate above used: direct assignment plus the event this
      // tournament currently belongs to.
      const access = await loadOrbiterAccess(
        context,
        data.tournament_id,
        (row as { event_id?: string | null } | null)?.event_id ?? null,
      );
      if (access && effectiveOrbiterStatus(access) === "active") {
        permissions = access.permissions;
      }
    }

    return { tournament: row as Tournament, permissions, role: membership.role };
  });
