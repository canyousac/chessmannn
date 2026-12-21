/**
 * Sprint 4 — server-side operation guard.
 *
 * Every tournament server function calls exactly one of these helpers before
 * it reads or writes. The guard resolves the tournament from whatever id the
 * caller supplied (tournament, round, pairing, playoff, match, enrollment) so
 * a hand-crafted RPC cannot smuggle an id from another academy or another
 * module, then applies the pure decision from `operation-authorization`.
 *
 * Throws a 403/404 `ServerFnError`, so denial is identical no matter which surface
 * called it (route loader, server function, server route).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  loadOrbiterAccess,
  resolveAcademyMembership,
  resolveMembershipInOrganization,
  type AcademyMembership,
} from "./academy.functions";
import {
  decideOperationAccess,
  operationDeniedMessage,
  type OperationAccessDecision,
  type TournamentOperation,
} from "./operation-authorization";
import { serverError } from "@/lib/server-error";

interface AuthContext {
  supabase: SupabaseClient;
  userId: string;
}

export interface OperationAuthorization {
  membership: AcademyMembership;
  tournamentId: string;
  decision: OperationAccessDecision;
}

/** Core gate: caller -> academy -> role -> assignment -> permission -> operation. */
export async function authorizeTournamentOperation(
  context: AuthContext,
  tournamentId: string,
  operation: TournamentOperation,
): Promise<OperationAuthorization> {
  // Warm the primary membership in parallel with the tournament read; the
  // decision then uses the caller's role in THE TOURNAMENT'S organization.
  const [, { data: tournament, error }] = await Promise.all([
    resolveAcademyMembership(context),
    context.supabase
      .from("tournaments")
      .select("id, organization_id, event_id")
      .eq("id", tournamentId)
      .maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  if (!tournament) throw serverError("Not found", 404);
  const tournamentRow = tournament as { organization_id: string; event_id?: string | null };
  const tournamentOrgId = tournamentRow.organization_id;
  const membership = await resolveMembershipInOrganization(context, tournamentOrgId);

  // Cross-academy guard: membership elsewhere grants nothing here.
  if (!membership || membership.academyId !== tournamentOrgId) {
    const decision = decideOperationAccess({
      role: null,
      memberStatus: null,
      access: null,
      operation,
    });
    throw serverError(operationDeniedMessage(decision), 403);
  }

  // Direct assignment OR an assignment to the event this tournament belongs to.
  const access =
    membership.role === "orbiter"
      ? await loadOrbiterAccess(context, tournamentId, tournamentRow.event_id ?? null)
      : null;
  const decision = decideOperationAccess({
    role: membership.role,
    memberStatus: membership.status,
    access,
    operation,
  });
  if (!decision.allowed) {
    throw serverError(operationDeniedMessage(decision), 403);
  }
  return { membership, tournamentId, decision };
}

async function resolveTournamentId(
  supabase: SupabaseClient,
  table: string,
  column: string,
  id: string,
  select: string,
  pick: (row: Record<string, unknown>) => string | null | undefined,
): Promise<string> {
  const { data, error } = await supabase.from(table).select(select).eq(column, id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw serverError("Not found", 404);
  const tournamentId = pick(data as unknown as Record<string, unknown>);
  if (!tournamentId) throw serverError("Not found", 404);
  return tournamentId;
}

function nested(row: Record<string, unknown>, key: string, field: string): string | undefined {
  const value = row[key];
  const record = Array.isArray(value) ? value[0] : value;
  return (record as Record<string, unknown> | null | undefined)?.[field] as string | undefined;
}

export async function authorizeRoundOperation(
  context: AuthContext,
  roundId: string,
  operation: TournamentOperation,
): Promise<OperationAuthorization> {
  const tournamentId = await resolveTournamentId(
    context.supabase,
    "rounds",
    "id",
    roundId,
    "id, tournament_id",
    (row) => row.tournament_id as string,
  );
  return authorizeTournamentOperation(context, tournamentId, operation);
}

export async function authorizePairingOperation(
  context: AuthContext,
  pairingId: string,
  operation: TournamentOperation,
): Promise<OperationAuthorization> {
  const tournamentId = await resolveTournamentId(
    context.supabase,
    "pairings",
    "id",
    pairingId,
    "id, round:rounds(tournament_id)",
    (row) => nested(row, "round", "tournament_id"),
  );
  return authorizeTournamentOperation(context, tournamentId, operation);
}

export async function authorizePlayoffOperation(
  context: AuthContext,
  playoffId: string,
  operation: TournamentOperation,
): Promise<OperationAuthorization> {
  const tournamentId = await resolveTournamentId(
    context.supabase,
    "playoffs",
    "id",
    playoffId,
    "id, tournament_id",
    (row) => row.tournament_id as string,
  );
  return authorizeTournamentOperation(context, tournamentId, operation);
}

export async function authorizePlayoffMatchOperation(
  context: AuthContext,
  matchId: string,
  operation: TournamentOperation,
): Promise<OperationAuthorization> {
  const tournamentId = await resolveTournamentId(
    context.supabase,
    "playoff_matches",
    "id",
    matchId,
    "id, playoff:playoffs(tournament_id)",
    (row) => nested(row, "playoff", "tournament_id"),
  );
  return authorizeTournamentOperation(context, tournamentId, operation);
}

export async function authorizeEnrollmentOperation(
  context: AuthContext,
  enrollmentId: string,
  operation: TournamentOperation,
): Promise<OperationAuthorization> {
  const tournamentId = await resolveTournamentId(
    context.supabase,
    "tournament_players",
    "id",
    enrollmentId,
    "id, tournament_id",
    (row) => row.tournament_id as string,
  );
  return authorizeTournamentOperation(context, tournamentId, operation);
}
