/**
 * Server-only loader for the caller's Arbiter grants in OTHER organizations.
 *
 * Reads go through the caller's own RLS-bound client: grant rows
 * (`user_id = auth.uid()`), tournaments (`tournaments_select_orbiter`) and
 * events (`events_select_orbiter`) and host names
 * (`orbiter_host_organization_names()` RPC, live grants only).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { ownArbiterRecordIds } from "./arbiter-identity";
import {
  assignedEventAccess,
  assignedTournamentAccess,
  grantTargets,
  liveCrossOrgGrants,
  type AssignmentInfo,
  type CrossOrgGrantRow,
} from "./cross-org-assignments";

interface AuthContext {
  supabase: SupabaseClient;
  userId: string;
}

export interface CrossOrgAssignments {
  grants: CrossOrgGrantRow[];
  tournaments: Map<string, AssignmentInfo>;
  events: Map<string, AssignmentInfo>;
  /** Tournament id -> slug/event, for workspace access views. */
  tournamentRefs: { id: string; slug: string; event_id: string | null }[];
}

const EMPTY: CrossOrgAssignments = {
  grants: [],
  tournaments: new Map(),
  events: new Map(),
  tournamentRefs: [],
};

/**
 * Host names, resolved through the caller's OWN client first: the
 * `orbiter_host_organization_names()` RPC returns id + name only for
 * organizations where the caller holds a live grant. Until that migration is
 * applied, fall back to a server-only service-role read restricted to the
 * organization ids from the caller's own live grants. Names are presentation
 * only; on any failure the UI shows a generic label.
 */
async function loadHostNames(
  context: AuthContext,
  organizationIds: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (organizationIds.length === 0) return names;
  const wanted = new Set(organizationIds);
  const { data: rpcRows, error: rpcError } = await context.supabase.rpc(
    "orbiter_host_organization_names",
  );
  if (!rpcError) {
    for (const row of (rpcRows ?? []) as { id: string; name: string }[]) {
      if (wanted.has(row.id)) names.set(row.id, row.name);
    }
    return names;
  }
  try {
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await getSupabaseAdmin()
      .from("organizations")
      .select("id, name")
      .in("id", organizationIds);
    for (const row of (data ?? []) as { id: string; name: string }[]) names.set(row.id, row.name);
  } catch {
    /* no RPC and no server secret: generic label */
  }
  return names;
}

export async function loadCrossOrgAssignments(
  context: AuthContext,
  homeOrganizationId: string | null,
): Promise<CrossOrgAssignments> {
  const recordIds = await ownArbiterRecordIds(context.supabase, context.userId);
  if (recordIds.length === 0) return EMPTY;
  return (async () => {
    const { data, error } = await context.supabase
      .from("orbiter_tournament_access")
      .select(
        "organization_id, tournament_id, event_id, status, expires_at, orbiter_permissions(permission)",
      )
      .in("user_id", recordIds);
    if (error) throw new Error(error.message);
    const grants = liveCrossOrgGrants(
      (data ?? []) as unknown as CrossOrgGrantRow[],
      homeOrganizationId,
    );
    if (grants.length === 0) return EMPTY;

    const targets = grantTargets(grants);
    const filters: string[] = [];
    if (targets.tournamentIds.length > 0)
      filters.push(`id.in.(${targets.tournamentIds.join(",")})`);
    if (targets.eventIds.length > 0) filters.push(`event_id.in.(${targets.eventIds.join(",")})`);

    const [tRes, eRes, hostNames] = await Promise.all([
      context.supabase
        .from("tournaments")
        .select("id, slug, organization_id, event_id")
        .in("organization_id", targets.organizationIds)
        .or(filters.join(",")),
      targets.eventIds.length > 0
        ? context.supabase.from("events").select("id, organization_id").in("id", targets.eventIds)
        : Promise.resolve({ data: [], error: null }),
      loadHostNames(context, targets.organizationIds),
    ]);
    if (tRes.error) throw new Error(tRes.error.message);
    if (eRes.error) throw new Error(eRes.error.message);

    const tRows = (tRes.data ?? []) as {
      id: string;
      slug: string;
      organization_id: string;
      event_id: string | null;
    }[];
    const tournaments = assignedTournamentAccess(grants, tRows, hostNames);
    const events = assignedEventAccess(
      grants,
      (eRes.data ?? []) as { id: string; organization_id: string }[],
      hostNames,
    );
    return {
      grants,
      tournaments,
      events,
      tournamentRefs: tRows
        .filter((t) => tournaments.has(t.id))
        .map((t) => ({ id: t.id, slug: t.slug, event_id: t.event_id })),
    };
  })();
}

/** Home organization id for any role (orbiter scope or staff org), or null. */
export async function resolveHomeOrganizationId(context: AuthContext): Promise<string | null> {
  const { resolveAcademyMembership } = await import("./academy.functions");
  const membership = await resolveAcademyMembership(context);
  return membership?.academyId ?? null;
}
