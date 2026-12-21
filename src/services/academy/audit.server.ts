/**
 * Sprint 5 — server-only audit writer/reader.
 *
 * Writes go through the SECURITY DEFINER RPC `academy_record_audit_event`, so
 * the actor is always derived from the verified session (auth.uid()) and never
 * from client input, and the academy of a tournament is resolved server-side.
 *
 * Audit failures are logged but never break the primary operation: an operator
 * must not lose a check-in because the trail write failed.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import type { AcademyAuditEvent, AuditMetadata } from "./audit-events";

export interface AuditWriteInput {
  organizationId: string;
  action: string;
  targetUserId?: string | null;
  targetTournamentId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: AuditMetadata;
}

export async function recordAuditEvent(
  supabase: SupabaseClient,
  input: AuditWriteInput,
): Promise<void> {
  const { error } = await supabase.rpc("academy_record_audit_event", {
    _org_id: input.organizationId,
    _action: input.action,
    _target_user_id: input.targetUserId ?? null,
    _target_tournament_id: input.targetTournamentId ?? null,
    _target_type: input.targetType ?? null,
    _target_id: input.targetId ?? null,
    _metadata: input.metadata ?? {},
  });
  if (error) console.warn(`academy_audit_log write failed (${input.action}):`, error.message);
}

interface AuditRow {
  id: string;
  organization_id: string;
  actor_user_id: string | null;
  actor_role: string | null;
  action: string;
  target_user_id: string | null;
  target_tournament_id: string | null;
  target_type: string | null;
  target_id: string | null;
  metadata: AuditMetadata | null;
  created_at: string;
}

export interface AuditQuery {
  academyId: string;
  action?: string | null;
  actorUserId?: string | null;
  tournamentId?: string | null;
  limit: number;
}

/**
 * Reads one page of events. The `organization_id` filter is applied here AND
 * enforced by RLS (admin-of-that-academy only), so a tampered academy id
 * returns nothing rather than another academy's trail.
 */
export async function fetchAuditEvents(
  supabase: SupabaseClient,
  query: AuditQuery,
): Promise<AcademyAuditEvent[]> {
  let builder = supabase
    .from("academy_audit_log")
    .select(
      "id, organization_id, actor_user_id, actor_role, action, target_user_id, target_tournament_id, target_type, target_id, metadata, created_at",
    )
    .eq("organization_id", query.academyId)
    .order("created_at", { ascending: false })
    .limit(query.limit);

  if (query.action) builder = builder.eq("action", query.action);
  if (query.actorUserId) builder = builder.eq("actor_user_id", query.actorUserId);
  if (query.tournamentId) builder = builder.eq("target_tournament_id", query.tournamentId);

  const { data, error } = await builder;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as AuditRow[];

  const userIds = [
    ...new Set(
      rows.flatMap((row) => [row.actor_user_id, row.target_user_id].filter(Boolean) as string[]),
    ),
  ];
  const tournamentIds = [
    ...new Set(rows.map((row) => row.target_tournament_id).filter(Boolean) as string[]),
  ];

  const profiles = new Map<string, { name: string | null; email: string | null }>();
  if (userIds.length > 0) {
    const { data: profileRows } = await supabase
      .from("profiles")
      .select("id, display_name, email")
      .in("id", userIds);
    for (const profile of (profileRows ?? []) as unknown as {
      id: string;
      display_name: string | null;
      email: string | null;
    }[]) {
      profiles.set(profile.id, { name: profile.display_name, email: profile.email });
    }
  }

  const tournaments = new Map<string, string>();
  if (tournamentIds.length > 0) {
    const { data: tournamentRows } = await supabase
      .from("tournaments")
      .select("id, name")
      .eq("organization_id", query.academyId)
      .in("id", tournamentIds);
    for (const tournament of (tournamentRows ?? []) as unknown as {
      id: string;
      name: string;
    }[]) {
      tournaments.set(tournament.id, tournament.name);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    action: row.action,
    actorUserId: row.actor_user_id,
    actorRole: row.actor_role,
    actorName: row.actor_user_id ? (profiles.get(row.actor_user_id)?.name ?? null) : null,
    actorEmail: row.actor_user_id ? (profiles.get(row.actor_user_id)?.email ?? null) : null,
    targetUserId: row.target_user_id,
    targetName: row.target_user_id ? (profiles.get(row.target_user_id)?.name ?? null) : null,
    targetEmail: row.target_user_id ? (profiles.get(row.target_user_id)?.email ?? null) : null,
    targetTournamentId: row.target_tournament_id,
    tournamentName: row.target_tournament_id
      ? (tournaments.get(row.target_tournament_id) ?? null)
      : null,
    metadata: row.metadata ?? {},
  }));
}
