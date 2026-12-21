import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  ACCESS_DENIED_MESSAGES,
  ORBITER_PERMISSIONS,
  decideTournamentAccess,
  effectiveOrbiterStatus,
  isAcademyAdmin,
  type AcademyRole,
  type MemberStatus,
  type OrbiterAccessRecord,
  type OrbiterAccessStatus,
  type OrbiterPermission,
} from "./academy-authorization";
import { cachedForUser } from "./authorization-cache";
import {
  loadMyArbiterIdentities,
  ownArbiterRecordIds,
  isIdentityMigrationMissing,
  removeAcademyArbiter,
} from "./arbiter-identity";
import {
  normalizeEmail,
  toRpcAssignments,
  validateAssignments,
  validateOrbiterInvite,
} from "./orbiter-management";
import {
  generateTemporaryPassword,
  isUsableCredentialResult,
  requiresPasswordChange,
  validateOrbiterAccount,
} from "./orbiter-credentials";
import { loadAcademyStaffDirectory } from "./staff-directory";
import { mergeOrbiterAccessRecords, type AccessTargetKind } from "./orbiter-event-access";
import { isUsablePasswordResetResult, type PasswordResetResult } from "./orbiter-admin-actions";
import { serverError } from "@/lib/server-error";
import { newlyGrantedTargets, type AccessTarget, type OrbiterEmailDelivery } from "./orbiter-email";
import {
  describeLinkResult,
  linkExistingAccountSchema,
  orbiterDetailsSchema,
  type LinkExistingAccountResult,
  type OrbiterContact,
} from "./orbiter-details";

interface AuthContext {
  supabase: SupabaseClient;
  userId: string;
}

export interface AcademyMembership {
  academyId: string;
  academyName: string;
  userId: string;
  role: AcademyRole;
  status: MemberStatus;
  createdAt: string;
  /** Membership-level onboarding flag: first login must set a real password. */
  mustChangePassword: boolean;
}

export interface AcademyStaffMember {
  academyId: string;
  userId: string;
  role: AcademyRole;
  status: MemberStatus;
  displayName: string | null;
  email: string | null;
  createdAt: string;
  updatedAt: string;
  /** Number of live tournament assignments (arbiters only). */
  activeAssignments: number;
}

export interface OrbiterAssignment {
  id: string;
  academyId: string;
  /** Exactly one of tournamentId / eventId is set (DB check constraint). */
  tournamentId: string | null;
  tournamentName: string | null;
  eventId: string | null;
  eventName: string | null;
  targetKind: AccessTargetKind;
  userId: string;
  status: OrbiterAccessStatus;
  /** Status after applying wall-clock expiry. */
  effectiveStatus: OrbiterAccessStatus;
  expiresAt: string | null;
  permissions: OrbiterPermission[];
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* Reusable server-side guards (plain helpers, not server functions)           */
/* -------------------------------------------------------------------------- */

/**
 * Resolves the caller's membership in their active academy. Returns null when
 * the caller has no membership row at all.
 */
export async function resolveAcademyMembership(
  context: AuthContext,
): Promise<AcademyMembership | null> {
  // Every authorized server function needs this same row. Within one screen's
  // burst of parallel calls it is resolved once instead of once per call.
  return loadAcademyMembership(context);
}

/**
 * The caller's membership in ONE specific organization. A user may own their
 * home organization and be an Arbiter elsewhere; tournament guards must judge
 * the caller by their role in the tournament's organization, never by
 * whichever membership happens to be oldest.
 */
export async function resolveMembershipInOrganization(
  context: AuthContext,
  organizationId: string,
): Promise<AcademyMembership | null> {
  const primary = await resolveAcademyMembership(context);
  if (primary?.academyId === organizationId) return primary;
  return loadAcademyMembership(context, organizationId);
}

async function loadAcademyMembership(
  context: AuthContext,
  organizationId?: string,
): Promise<AcademyMembership | null> {
  let query = context.supabase
    .from("organization_members")
    // LEFT join, never `organizations!inner(...)`: the organizations SELECT
    // policy is staff-only (`is_org_member(..., 'member')`, which deliberately
    // excludes arbiters), so an inner join silently dropped every orbiter's own
    // membership row and made them look like non-members.
    .select(
      "organization_id, user_id, role, status, must_change_password, created_at, organizations(name)",
    )
    .eq("user_id", context.userId);
  if (organizationId) query = query.eq("organization_id", organizationId);
  const { data, error } = await query
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const identities = await loadMyArbiterIdentities(context.supabase);
  const identity = identities
    ?.filter((r) => !r.retired_at && (!organizationId || r.organization_id === organizationId))
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  if (identity && (!data || identity.created_at < (data as { created_at: string }).created_at)) {
    return {
      academyId: identity.organization_id,
      academyName: "Academy",
      userId: context.userId,
      role: "orbiter",
      status: identity.status,
      createdAt: identity.created_at,
      mustChangePassword: identity.must_change_password,
    };
  }
  if (!data) return null;
  const row = data as unknown as {
    organization_id: string;
    user_id: string;
    role: AcademyRole;
    status: MemberStatus;
    must_change_password: boolean | null;
    created_at: string;
    organizations?: { name: string } | null;
  };
  return {
    academyId: row.organization_id,
    academyName: row.organizations?.name ?? "Academy",
    userId: row.user_id,
    role: row.role,
    status: row.status ?? "active",
    createdAt: row.created_at,
    mustChangePassword: row.must_change_password === true,
  };
}

/** Throws 403 unless this membership is an ACTIVE admin/owner of its organization. */
export function assertAdminMembership(membership: AcademyMembership | null): AcademyMembership {
  if (!membership || membership.status !== "active" || !isAcademyAdmin(membership.role)) {
    throw serverError("Forbidden: academy admin access required", 403);
  }
  return membership;
}

/** Throws 403 unless the caller is an ACTIVE academy ADMIN (or owner). */
export async function assertAcademyAdmin(context: AuthContext): Promise<AcademyMembership> {
  const membership = await resolveAcademyMembership(context);
  if (!membership || membership.status !== "active" || !isAcademyAdmin(membership.role)) {
    throw serverError("Forbidden: academy admin access required", 403);
  }
  return membership;
}

interface RawAccessRow {
  status: OrbiterAccessStatus;
  expires_at: string | null;
  orbiter_permissions: { permission: OrbiterPermission }[] | null;
}

const toAccessRecord = (row: RawAccessRow): OrbiterAccessRecord => ({
  status: row.status,
  expiresAt: row.expires_at,
  permissions: (row.orbiter_permissions ?? []).map((p) => p.permission),
});

/**
 * The caller's own access to ONE tournament.
 *
 * Two sources are equally valid and are merged: a direct assignment to the
 * tournament, and an assignment to the event the tournament CURRENTLY belongs
 * to. Event-derived access is therefore resolved live — attaching, detaching or
 * moving a tournament changes access with no assignment rows rewritten.
 *
 * `eventId` is passed in by the caller, which already read the tournament row,
 * so this adds no extra query for the common (standalone) case.
 */
export async function loadOrbiterAccess(
  context: AuthContext,
  tournamentId: string,
  eventId?: string | null,
): Promise<OrbiterAccessRecord | null> {
  const recordIds = await ownArbiterRecordIds(context.supabase, context.userId);
  if (recordIds.length === 0) return null;
  if (!eventId) {
    const { data, error } = await context.supabase
      .from("orbiter_tournament_access")
      .select("status, expires_at, orbiter_permissions(permission)")
      .eq("tournament_id", tournamentId)
      .in("user_id", recordIds)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return toAccessRecord(data as unknown as RawAccessRow);
  }
  const { data, error } = await context.supabase
    .from("orbiter_tournament_access")
    .select("status, expires_at, orbiter_permissions(permission)")
    .in("user_id", recordIds)
    .or(`tournament_id.eq.${tournamentId},event_id.eq.${eventId}`);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as RawAccessRow[];
  return mergeOrbiterAccessRecords(rows.map(toAccessRecord));
}

/**
 * The single authorization gate for academy tournament operations. Verifies:
 * authenticated -> academy membership -> role -> tournament assignment ->
 * assignment active/not expired -> required permission.
 *
 * Throws a 403 Response, so it is safe to call from any server function or
 * server route regardless of what the UI shows.
 */
export async function authorizeTournamentAccess(
  context: AuthContext,
  tournamentId: string,
  permission: OrbiterPermission,
): Promise<{ membership: AcademyMembership; via: "academy_staff" | "orbiter_permission" }> {
  const { data: tournament, error } = await context.supabase
    .from("tournaments")
    .select("id, organization_id, event_id")
    .eq("id", tournamentId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!tournament) throw serverError("Not found", 404);

  const tournamentRow = tournament as { organization_id: string; event_id?: string | null };
  const tournamentOrgId = tournamentRow.organization_id;
  const membership = await resolveMembershipInOrganization(context, tournamentOrgId);
  // Cross-academy guard: membership in another academy grants nothing here.
  if (!membership || membership.academyId !== tournamentOrgId) {
    throw serverError(`Forbidden: ${ACCESS_DENIED_MESSAGES.not_a_member}`, 403);
  }

  // Arbiters reach a tournament directly OR through the event it belongs to.
  const access =
    membership.role === "orbiter"
      ? await loadOrbiterAccess(context, tournamentId, tournamentRow.event_id ?? null)
      : null;
  const decision = decideTournamentAccess({
    role: membership.role,
    memberStatus: membership.status,
    access,
    permission,
  });
  if (!decision.allowed) {
    throw serverError(`Forbidden: ${ACCESS_DENIED_MESSAGES[decision.reason]}`, 403);
  }
  return { membership, via: decision.reason as "academy_staff" | "orbiter_permission" };
}

/* -------------------------------------------------------------------------- */
/* Server functions                                                            */
/* -------------------------------------------------------------------------- */

/** Who am I in this academy? Used by navigation + route guards. */
export const getMyAcademyMembership = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AcademyMembership | null> =>
    resolveAcademyMembership(context),
  );

/** Admin-only: academy staff list (admins, members, arbiters). */
export const listAcademyStaff = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AcademyStaffMember[]> => {
    const membership = await assertAcademyAdmin(context);
    const [staff, contacts] = await Promise.all([
      loadAcademyStaffDirectory(context, membership.academyId),
      context.supabase
        .from("academy_orbiter_contacts")
        .select("user_id, email, display_name, revision")
        .eq("organization_id", membership.academyId),
    ]);
    if (contacts.error && !["42P01", "PGRST205"].includes(contacts.error.code))
      throw new Error(contacts.error.message);
    const byUser = new Map(
      ((contacts.data ?? []) as OrbiterContact[]).map((row) => [row.user_id, row]),
    );
    return staff.map((row) => {
      const contact = row.role === "orbiter" ? byUser.get(row.userId) : null;
      return contact ? { ...row, email: contact.email, displayName: contact.display_name } : row;
    });
  });

export const updateOrbiterDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => orbiterDetailsSchema.parse(data))
  .handler(async ({ context, data }) => {
    const membership = await assertAcademyAdmin(context);
    const saved = await context.supabase.rpc("academy_edit_arbiter_record", {
      _org_id: membership.academyId,
      _record_id: data.userId,
      _email: data.email,
      _display_name: data.displayName,
    });
    if (saved.error) {
      if (isIdentityMigrationMissing(saved.error))
        throw serverError(
          "Saving requires the reviewed Arbiter identity migration. No account or record was changed.",
          409,
        );
      throw serverError(saved.error.message, saved.error.code === "23505" ? 409 : 400);
    }
    const result = saved.data as {
      email: string;
      displayName: string | null;
      emailChanged: boolean;
      associated?: boolean;
    };
    const { sendCurrentOrbiterNotice } = await import("./orbiter-notifications.server");
    // Saving and delivery are separate outcomes: a mail failure never hides a successful edit.
    let emailDelivery: OrbiterEmailDelivery | undefined;
    if (result.emailChanged) {
      try {
        emailDelivery = await sendCurrentOrbiterNotice(
          context.supabase,
          membership,
          data.userId,
          "corrected",
        );
      } catch {
        emailDelivery = {
          status: "failed",
          kind: "corrected",
          error: "Details saved, but the access email could not be sent.",
        };
      }
    }
    return { ...result, emailDelivery, conflict: null as null };
  });

/**
 * Admin-only, explicit second step after a correction hit an existing account:
 * give THAT account the Arbiter's live assignments in this academy. The
 * account's sign-in email, password, ownership and other memberships are never
 * touched and no password-setup invitation is sent.
 */
export const linkOrbiterToExistingAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => linkExistingAccountSchema.parse(data))
  .handler(async ({ context, data }) => {
    const membership = await assertAcademyAdmin(context);
    const identities = await loadMyArbiterIdentities(context.supabase);
    if (identities === null)
      throw serverError("Account association requires the reviewed identity migration.", 409);
    const { data: raw, error } = await context.supabase.rpc(
      "academy_link_orbiter_existing_account",
      { _org_id: membership.academyId, _source_user_id: data.userId, _email: data.email },
    );
    if (error) throw serverError(error.message, error.code === "23505" ? 409 : 403);
    const result = raw as LinkExistingAccountResult;
    const outcome = describeLinkResult(result);
    let emailDelivery: OrbiterEmailDelivery | undefined;
    if (result.state === "linked" && result.added > 0) {
      emailDelivery = await sendAccessNotice(context, membership, result.userId, "added", []);
    }
    return { ...outcome, state: result.state, emailDelivery };
  });

export const listOrbiterEmailStatuses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const membership = await assertAcademyAdmin(context);
    const { data, error } = await context.supabase
      .from("academy_orbiter_email_attempts")
      .select("user_id, recipient, status, started_at, error")
      .eq("organization_id", membership.academyId)
      .order("started_at", { ascending: false })
      .limit(500);
    if (error && !["42P01", "PGRST205"].includes(error.code)) throw new Error(error.message);
    return (data ?? []) as {
      user_id: string;
      recipient: string;
      status: string;
      started_at: string;
      error: string | null;
    }[];
  });

/**
 * Admin-only: orbiter assignments with their permissions. One row targets
 * either a tournament or a whole event — the event's tournaments are resolved
 * from the live Event -> Tournament relation, never duplicated as rows.
 */
export const listOrbiterAssignments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OrbiterAssignment[]> => {
    const membership = await assertAcademyAdmin(context);
    const { data, error } = await context.supabase
      .from("orbiter_tournament_access")
      .select(
        "id, organization_id, tournament_id, event_id, user_id, status, expires_at, created_at, updated_at, tournaments(name), events(name), orbiter_permissions(permission)",
      )
      .eq("organization_id", membership.academyId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (
      (data ?? []) as unknown as {
        id: string;
        organization_id: string;
        tournament_id: string | null;
        event_id: string | null;
        user_id: string;
        status: OrbiterAccessStatus;
        expires_at: string | null;
        created_at: string;
        updated_at: string;
        tournaments: { name: string } | null;
        events: { name: string } | null;
        orbiter_permissions: { permission: OrbiterPermission }[] | null;
      }[]
    ).map((row) => ({
      id: row.id,
      academyId: row.organization_id,
      tournamentId: row.tournament_id ?? null,
      tournamentName: row.tournaments?.name ?? null,
      eventId: row.event_id ?? null,
      eventName: row.events?.name ?? null,
      targetKind: (row.event_id ? "event" : "tournament") as AccessTargetKind,
      userId: row.user_id,
      status: row.status,
      effectiveStatus: effectiveOrbiterStatus({ status: row.status, expiresAt: row.expires_at }),
      expiresAt: row.expires_at,
      permissions: (row.orbiter_permissions ?? []).map((p) => p.permission),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })) as OrbiterAssignment[];
  });

const assignmentSchema = z.object({
  tournament_id: z.guid(),
  user_id: z.guid(),
  expires_at: z.string().datetime().nullable().optional(),
  permissions: z.array(z.enum(ORBITER_PERMISSIONS)).min(1),
});

/**
 * Admin-only: assign an orbiter to ONE tournament with an explicit permission
 * set. Tournament assignment and permission assignment stay separate rows so
 * permissions can differ per tournament.
 */
export const upsertOrbiterAssignment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => assignmentSchema.parse(data))
  .handler(async ({ context, data }): Promise<{ id: string }> => {
    const membership = await assertAcademyAdmin(context);
    const { data: tournament, error: tError } = await context.supabase
      .from("tournaments")
      .select("id, organization_id")
      .eq("id", data.tournament_id)
      .maybeSingle();
    if (tError) throw new Error(tError.message);
    if (
      !tournament ||
      (tournament as { organization_id: string }).organization_id !== membership.academyId
    ) {
      throw serverError("Forbidden: tournament belongs to another academy", 403);
    }

    const { data: row, error } = await context.supabase
      .from("orbiter_tournament_access")
      .upsert(
        {
          organization_id: membership.academyId,
          tournament_id: data.tournament_id,
          user_id: data.user_id,
          status: "active",
          expires_at: data.expires_at ?? null,
          granted_by: context.userId,
          revoked_at: null,
        },
        { onConflict: "tournament_id,user_id" },
      )
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    const accessId = (row as { id: string }).id;
    const { error: clearError } = await context.supabase
      .from("orbiter_permissions")
      .delete()
      .eq("access_id", accessId);
    if (clearError) throw new Error(clearError.message);
    const { error: permError } = await context.supabase
      .from("orbiter_permissions")
      .insert(data.permissions.map((permission) => ({ access_id: accessId, permission })));
    if (permError) throw new Error(permError.message);
    return { id: accessId };
  });

const lifecycleSchema = z.object({
  id: z.guid(),
  action: z.enum(["revoke", "reactivate"]),
});

/** Admin-only: revoke or reactivate an assignment. History is never deleted. */
export const setOrbiterAssignmentStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => lifecycleSchema.parse(data))
  .handler(async ({ context, data }): Promise<{ status: OrbiterAccessStatus }> => {
    const membership = await assertAcademyAdmin(context);
    const status: OrbiterAccessStatus = data.action === "revoke" ? "revoked" : "active";
    const { error } = await context.supabase
      .from("orbiter_tournament_access")
      .update({
        status,
        revoked_at: data.action === "revoke" ? new Date().toISOString() : null,
      })
      .eq("id", data.id)
      .eq("organization_id", membership.academyId);
    if (error) throw new Error(error.message);
    return { status };
  });

/* -------------------------------------------------------------------------- */
/* Staff & Arbiters management (admin-only)                                    */
/* -------------------------------------------------------------------------- */

export interface AssignableTournament {
  id: string;
  name: string;
  academyId: string;
  status: string;
  /** Event this tournament currently belongs to, if any. */
  eventId: string | null;
}

export interface AssignableEvent {
  id: string;
  name: string;
  academyId: string;
  status: string;
}

/** Admin-only: tournaments of the caller's academy ONLY (assignment selector). */
export const listAssignableTournaments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AssignableTournament[]> => {
    const membership = await assertAcademyAdmin(context);
    const { data, error } = await context.supabase
      .from("tournaments")
      .select("id, name, organization_id, status, event_id")
      .eq("organization_id", membership.academyId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (
      (data ?? []) as unknown as {
        id: string;
        name: string;
        organization_id: string;
        status: string;
        event_id: string | null;
      }[]
    ).map((row) => ({
      id: row.id,
      name: row.name,
      academyId: row.organization_id,
      status: row.status,
      eventId: row.event_id ?? null,
    }));
  });

/**
 * Admin-only: events of the caller's academy ONLY. Paired with
 * `listAssignableTournaments`, this is the whole selector: two reads for the
 * page, not one read per Arbiter.
 */
export const listAssignableEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AssignableEvent[]> => {
    const membership = await assertAcademyAdmin(context);
    const { data, error } = await context.supabase
      .from("events")
      .select("id, name, organization_id, status")
      .eq("organization_id", membership.academyId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (
      (data ?? []) as unknown as {
        id: string;
        name: string;
        organization_id: string;
        status: string;
      }[]
    ).map((row) => ({
      id: row.id,
      name: row.name,
      academyId: row.organization_id,
      status: row.status,
    }));
  });

export interface PendingOrbiterInvite {
  inviteId: string;
  academyId: string;
  email: string;
  displayName: string | null;
  createdAt: string;
  assignments: {
    tournamentId: string | null;
    tournamentName: string | null;
    eventId: string | null;
    eventName: string | null;
    targetKind: AccessTargetKind;
    status: OrbiterAccessStatus;
    expiresAt: string | null;
    permissions: OrbiterPermission[];
  }[];
}

/** Admin-only: arbiters invited by email who have not signed up yet. */
export const listPendingOrbiterInvites = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PendingOrbiterInvite[]> => {
    const membership = await assertAcademyAdmin(context);
    const { data, error } = await context.supabase
      .from("academy_orbiter_invites")
      .select(
        "id, organization_id, email, display_name, created_at, academy_orbiter_invite_assignments(tournament_id, event_id, status, expires_at, permissions, tournaments(name), events(name))",
      )
      .eq("organization_id", membership.academyId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (
      (data ?? []) as unknown as {
        id: string;
        organization_id: string;
        email: string;
        display_name: string | null;
        created_at: string;
        academy_orbiter_invite_assignments:
          | {
              tournament_id: string | null;
              event_id: string | null;
              status: OrbiterAccessStatus;
              expires_at: string | null;
              permissions: OrbiterPermission[] | null;
              tournaments: { name: string } | null;
              events: { name: string } | null;
            }[]
          | null;
      }[]
    ).map((row) => ({
      inviteId: row.id,
      academyId: row.organization_id,
      email: row.email,
      displayName: row.display_name,
      createdAt: row.created_at,
      assignments: (row.academy_orbiter_invite_assignments ?? []).map((a) => ({
        tournamentId: a.tournament_id ?? null,
        tournamentName: a.tournaments?.name ?? null,
        eventId: a.event_id ?? null,
        eventName: a.events?.name ?? null,
        targetKind: (a.event_id ? "event" : "tournament") as AccessTargetKind,
        status: a.status,
        expiresAt: a.expires_at,
        permissions: a.permissions ?? [],
      })),
    }));
  });

/** Exactly one target per assignment, mirroring the DB check constraint. */
const draftSchema = z
  .object({
    tournamentId: z.guid().nullable().optional(),
    eventId: z.guid().nullable().optional(),
    permissions: z.array(z.enum(ORBITER_PERMISSIONS)),
    expiresAt: z.string().datetime().nullable(),
  })
  .refine((v) => Boolean(v.tournamentId) !== Boolean(v.eventId), {
    message: "Each assignment must target exactly one event or one tournament",
  });

const inviteSchema = z.object({
  email: z.string().min(3),
  displayName: z.string().trim().max(120).nullable().optional(),
  assignments: z.array(draftSchema),
});

/**
 * Admin-only: add an Arbiter by email.
 *
 * Reuses the project's existing Supabase email/password authentication — no
 * second auth system and no password handling here. If the person already has
 * an account, the academy membership + tournament assignments are created
 * immediately; otherwise the grant is stored as a pending invite that
 * materializes when they sign up with that email (claimAcademyInvites).
 */
export const inviteOrbiter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => inviteSchema.parse(data))
  .handler(async ({ context, data }): Promise<{ state: "active" | "pending" }> => {
    const membership = await assertAcademyAdmin(context);
    const validation = validateOrbiterInvite({ email: data.email, assignments: data.assignments });
    if (!validation.ok) throw serverError(validation.errors.join(" "), 400);
    const { data: result, error } = await context.supabase.rpc("academy_invite_orbiter", {
      _org_id: membership.academyId,
      _email: normalizeEmail(data.email),
      _display_name: data.displayName ?? null,
      _assignments: toRpcAssignments(data.assignments),
    });
    if (error) throw serverError(`Forbidden: ${error.message}`, 403);
    return { state: ((result as { state?: string } | null)?.state ?? "pending") as "active" };
  });

const saveSchema = z
  .object({
    userId: z.guid().nullable().optional(),
    inviteId: z.guid().nullable().optional(),
    assignments: z.array(draftSchema),
  })
  .refine((v) => Boolean(v.userId) !== Boolean(v.inviteId), {
    message: "Specify exactly one of userId / inviteId",
  });

/**
 * Admin-only: replace an Arbiter's tournament assignments, permissions and
 * expiries in one operation. Removed tournaments are REVOKED (audit history is
 * preserved), never deleted.
 */
export const saveOrbiterAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveSchema.parse(data))
  .handler(async ({ context, data }): Promise<SaveOrbiterAccessResult> => {
    const membership = await assertAcademyAdmin(context);
    const validation = validateAssignments(data.assignments);
    if (!validation.ok) throw serverError(validation.errors.join(" "), 400);
    // Live grants BEFORE the save, so only genuinely new access is announced.
    let liveBefore: { eventId: string | null; tournamentId: string | null }[] = [];
    if (data.userId) {
      const { data: rows, error: beforeError } = await context.supabase
        .from("orbiter_tournament_access")
        .select("tournament_id, event_id, status, expires_at")
        .eq("organization_id", membership.academyId)
        .eq("user_id", data.userId);
      if (beforeError) throw new Error(beforeError.message);
      liveBefore = (
        (rows ?? []) as {
          tournament_id: string | null;
          event_id: string | null;
          status: OrbiterAccessStatus;
          expires_at: string | null;
        }[]
      )
        .filter(
          (r) => effectiveOrbiterStatus({ status: r.status, expiresAt: r.expires_at }) === "active",
        )
        .map((r) => ({ eventId: r.event_id, tournamentId: r.tournament_id }));
    }
    const { data: result, error } = await context.supabase.rpc("academy_save_orbiter_access", {
      _org_id: membership.academyId,
      _user_id: data.userId ?? null,
      _invite_id: data.inviteId ?? null,
      _assignments: toRpcAssignments(data.assignments),
    });
    if (error) throw serverError(`Forbidden: ${error.message}`, 403);
    const assignments = (result as { assignments?: number } | null)?.assignments ?? 0;

    // Sent only after the save succeeded, and only for newly granted targets.
    // A delivery failure never rolls the save back; the admin may retry.
    const newTargets = data.userId ? newlyGrantedTargets(liveBefore, data.assignments) : [];
    if (!data.userId || newTargets.length === 0) return { assignments };
    const emailDelivery = await sendAccessNotice(
      context,
      membership,
      data.userId,
      "added",
      newTargets,
    );
    return { assignments, emailDelivery, newTargets };
  });

export interface SaveOrbiterAccessResult {
  assignments: number;
  /** Present only when the save granted new access to an existing account. */
  emailDelivery?: OrbiterEmailDelivery;
  newTargets?: AccessTarget[];
}

/** Existing-account notice: email looked up server-side; never a password. */
async function sendAccessNotice(
  context: AuthContext,
  membership: { academyId: string; academyName: string },
  userId: string,
  kind: "access" | "added",
  targets: AccessTarget[],
): Promise<OrbiterEmailDelivery> {
  const { sendCurrentOrbiterNotice } = await import("./orbiter-notifications.server");
  void targets;
  try {
    return await sendCurrentOrbiterNotice(context.supabase, membership, userId, kind);
  } catch {
    return { status: "failed", kind, error: "Access saved, but the email could not be sent." };
  }
}

const accessStatusSchema = z.object({
  accessId: z.guid(),
  action: z.enum(["revoke", "restore"]),
  expiresAt: z.string().datetime().nullable().optional(),
});

/**
 * Admin-only: revoke or restore one tournament assignment. Restoring an already
 * expired assignment requires an explicit new future expiry.
 */
export const setOrbiterAccessStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => accessStatusSchema.parse(data))
  .handler(async ({ context, data }): Promise<{ status: OrbiterAccessStatus }> => {
    const membership = await assertAcademyAdmin(context);
    const { data: result, error } = await context.supabase.rpc(
      "academy_set_orbiter_access_status",
      {
        _org_id: membership.academyId,
        _access_id: data.accessId,
        _action: data.action,
        _expires_at: data.expiresAt ?? null,
      },
    );
    if (error) throw serverError(error.message, 400);
    return { status: ((result as { status?: string } | null)?.status ?? "active") as "active" };
  });

/**
 * Any signed-in user: materializes orbiter invites addressed to their email.
 * Called once after sign-in, so an invited operator becomes an active Arbiter
 * without a separate onboarding flow.
 */
export const claimAcademyInvites = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ claimed: number }> => {
    const { data, error } = await context.supabase.rpc("claim_academy_orbiter_invites");
    if (error) throw new Error(error.message);
    return { claimed: typeof data === "number" ? data : 0 };
  });

/* -------------------------------------------------------------------------- */
/* Direct Arbiter onboarding (admin-created account + temporary password)       */
/* -------------------------------------------------------------------------- */

const createAccountSchema = z.object({
  email: z.string().min(3),
  displayName: z.string().trim().max(120).nullable().optional(),
  assignments: z.array(draftSchema),
});

export interface CreatedOrbiterAccount {
  email: string;
  /**
   * Returned exactly once, for the admin to hand over. Never stored or logged.
   * `null` when the person already had an account — an existing password is
   * never replaced, so there is nothing to hand over.
   */
  temporaryPassword: string | null;
  userId: string;
  accountExisted: boolean;
  /** Provider acceptance only — not proof of inbox delivery. */
  emailDelivery: OrbiterEmailDelivery;
}

/**
 * Admin-only: create an Arbiter login account directly.
 *
 * The admin gets a one-time temporary password to hand to the operator; the
 * membership is flagged `must_change_password`, so the first login is forced
 * through the password change screen. After provisioning, a Resend email is sent (credentials for new accounts, an access notice otherwise); no invitation row is
 * created — a matching legacy pending invite is superseded by the RPC.
 *
 * Authorization is decided with the caller's own client (RLS + the academy
 * RPCs). The service-role client is used only for Auth Admin work, which has no
 * user-level equivalent.
 */
export const createOrbiterAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => createAccountSchema.parse(data))
  .handler(async ({ context, data }): Promise<CreatedOrbiterAccount> => {
    const membership = await assertAcademyAdmin(context);
    const validation = validateOrbiterAccount({ email: data.email, assignments: data.assignments });
    if (!validation.ok) throw serverError(validation.errors.join(" "), 400);

    const email = normalizeEmail(data.email);
    const displayName = data.displayName?.trim() ? data.displayName.trim() : null;
    // Generated server-side only; it exists just long enough to create the Auth
    // user and be returned once to the calling admin.
    const temporaryPassword = generateTemporaryPassword();

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();

    let userId: string | null = null;
    let createdNow = false;

    const created = await admin.auth.admin.createUser({
      email,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: displayName ? { full_name: displayName } : {},
    });
    if (created.data?.user) {
      userId = created.data.user.id;
      createdNow = true;
    } else {
      // Existing account: keep its password untouched and only grant academy
      // access. No temporary password is issued or shown for this case.
      const existingId = await findAuthUserIdByEmail(admin, email);
      if (!existingId) {
        throw serverError(created.error?.message ?? "Could not create the Arbiter account", 400);
      }
      userId = existingId;
    }

    const { data: provisioned, error } = await context.supabase.rpc("academy_provision_orbiter", {
      _org_id: membership.academyId,
      _user_id: userId,
      _email: email,
      _display_name: displayName,
      _assignments: toRpcAssignments(data.assignments),
      _must_change_password: createdNow,
    });

    if (error) {
      // Compensation: an account we just created must not survive a failed
      // provisioning step, otherwise the email is taken by an orphan login that
      // belongs to no academy. Pre-existing accounts are never deleted.
      if (createdNow && userId) {
        try {
          await admin.auth.admin.deleteUser(userId);
        } catch {
          /* best effort: the provisioning error below is the reportable one */
        }
      }
      throw serverError(`Forbidden: ${error.message}`, 403);
    }

    const recordId = (provisioned as { user_id?: string } | null)?.user_id ?? userId;
    const credentials = {
      email,
      temporaryPassword: createdNow ? temporaryPassword : null,
      userId: recordId,
      accountExisted: !createdNow,
    };
    // Never report success without the credentials the admin needs to hand over.
    if (!isUsableCredentialResult(credentials)) {
      throw serverError(
        "The Arbiter account was provisioned but its credentials could not be returned. Contact support before retrying.",
        500,
      );
    }

    // Sent only after account + grants succeeded. A delivery failure never
    // undoes provisioning; it is reported so the admin can retry safely.
    const emailDelivery = await sendAccessNotice(
      context,
      membership,
      recordId,
      "access",
      data.assignments,
    );
    return { ...credentials, emailDelivery };
  });

const retryEmailSchema = z.object({
  userId: z.string().uuid(),
  /** Only for a new account still awaiting its first-login password change. */
  temporaryPassword: z.string().min(8).max(128).nullable().optional(),
  assignments: z.array(draftSchema).optional(),
  /** "added" re-sends a new-assignment notice; never carries a password. */
  kind: z.enum(["access", "added", "corrected"]).optional(),
});

/**
 * Admin-only: re-send the Arbiter email after a delivery failure. Never creates
 * an account, never changes grants and never generates or resets a password.
 * The same idempotency key as the original send lets the provider drop a
 * duplicate of an already accepted message.
 */
export const retryOrbiterAccessEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => retryEmailSchema.parse(data))
  .handler(async ({ context, data }): Promise<OrbiterEmailDelivery> => {
    const membership = await assertAcademyAdmin(context);
    const { sendCurrentOrbiterNotice } = await import("./orbiter-notifications.server");
    return sendCurrentOrbiterNotice(
      context.supabase,
      membership,
      data.userId,
      data.kind ?? "access",
    );
  });

/** Auth Admin has no "get by email", so page through the user list. */
async function findAuthUserIdByEmail(admin: SupabaseClient, email: string): Promise<string | null> {
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw serverError(error.message, 400);
    const users = data?.users ?? [];
    const match = users.find((user) => (user.email ?? "").toLowerCase() === email);
    if (match) return match.id;
    if (users.length < 200) return null;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Admin row actions: temporary password reset + academy access removal         */
/* -------------------------------------------------------------------------- */

/**
 * Admin-only: generate a fresh ADMIN-GENERATED TEMPORARY PASSWORD for an
 * existing Arbiter of the caller's academy. Repeatable without limit; each call
 * replaces the previous credential.
 *
 * Authorization is decided in SQL (`academy_orbiter_reset_target`) with the
 * caller's own client: academy admin -> target is a member of THAT academy ->
 * target role is `orbiter` -> membership still active. The service-role client
 * is only used for the Auth Admin password write, which has no user-level
 * equivalent.
 *
 * Session behaviour: Supabase's Auth Admin API exposes no supported way to
 * revoke another user's refresh tokens from this architecture
 * (`auth.admin.signOut` needs that user's own JWT), so an already signed-in
 * Arbiter session may survive until it expires. No custom invalidation
 * mechanism is invented; the `must_change_password` flag forces the next
 * authenticated session through the existing password-change gate.
 *
 * The temporary password is never persisted, logged, or added to audit
 * metadata — it is returned exactly once from this call.
 */
export const resetOrbiterPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ userId: z.guid() }).parse(data))
  .handler(async ({ context, data }): Promise<PasswordResetResult> => {
    const membership = await assertAcademyAdmin(context);

    const { data: target, error: targetError } = await context.supabase.rpc(
      "academy_orbiter_reset_target",
      { _org_id: membership.academyId, _user_id: data.userId },
    );
    if (targetError) throw serverError(`Forbidden: ${targetError.message}`, 403);
    const email = (target as { email?: string } | null)?.email ?? null;
    if (!email) throw serverError("Forbidden: target is not a resettable Arbiter", 403);

    const temporaryPassword = generateTemporaryPassword();
    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const updated = await admin.auth.admin.updateUserById(data.userId, {
      password: temporaryPassword,
    });
    // Never echo the provider error verbatim: it can quote the submitted value.
    if (updated.error || !updated.data?.user) {
      throw serverError("Could not set a new temporary password for this Arbiter.", 400);
    }

    const { error: markError } = await context.supabase.rpc("academy_mark_orbiter_password_reset", {
      _org_id: membership.academyId,
      _user_id: data.userId,
    });
    if (markError) throw serverError(`Forbidden: ${markError.message}`, 403);

    const result: PasswordResetResult = { email, temporaryPassword, userId: data.userId };
    if (!isUsablePasswordResetResult(result)) {
      throw serverError(
        "The password was reset but the credentials could not be returned. Reset again before handing anything over.",
        500,
      );
    }
    return result;
  });

/**
 * Admin-only: remove an Arbiter from the academy, or restore a removed one.
 *
 * Removal is a revocation, never a delete: the membership is suspended, live
 * tournament assignments are revoked, and every assignment/audit row is kept
 * for history. The Supabase Auth user is never deleted.
 */
export const setOrbiterMembership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ userId: z.guid(), action: z.enum(["remove", "restore"]) }).parse(data),
  )
  .handler(
    async ({ context, data }): Promise<{ status: MemberStatus; revokedAssignments: number }> => {
      const membership = await assertAcademyAdmin(context);
      const { data: result, error } = await context.supabase.rpc("academy_set_orbiter_membership", {
        _org_id: membership.academyId,
        _user_id: data.userId,
        _action: data.action,
      });
      if (error) throw serverError(`Forbidden: ${error.message}`, 403);
      const row = result as { status?: string; revoked_assignments?: number } | null;
      return {
        status: (row?.status ?? "active") as MemberStatus,
        revokedAssignments: row?.revoked_assignments ?? 0,
      };
    },
  );

/** Irreversible academy-record retirement; never deletes the associated global login. */
export const deleteOrbiterPermanently = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ userId: z.guid() }).parse(data))
  .handler(async ({ context, data }): Promise<{ userId: string; email: string | null }> => {
    const membership = await assertAcademyAdmin(context);
    return removeAcademyArbiter(context.supabase, membership.academyId, data.userId);
  });

export interface PasswordChangeRequirement {
  required: boolean;
  academyId: string | null;
  academyName: string | null;
}

/**
 * Does the CURRENT academy membership of this session still require a password
 * change? Resolved from the membership the app is actually using, not from a
 * global scan of the flag.
 */
export const getMyPasswordChangeRequirement = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PasswordChangeRequirement> => {
    const membership = await resolveAcademyMembership(context);
    return {
      required: requiresPasswordChange(membership),
      academyId: membership?.academyId ?? null,
      academyName: membership?.academyName ?? null,
    };
  });

/**
 * Clears the forced-change flag for the caller's membership in ONE academy,
 * after Supabase Auth has accepted the new password. Only the caller's own
 * membership can be affected (the RPC keys on auth.uid()).
 */
export const completeOrbiterPasswordChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ academyId: z.guid() }).parse(data))
  .handler(async ({ context, data }): Promise<{ cleared: boolean }> => {
    const { data: result, error } = await context.supabase.rpc("academy_complete_password_change", {
      _org_id: data.academyId,
    });
    if (error) throw serverError(error.message, 400);
    return { cleared: (result as { cleared?: boolean } | null)?.cleared === true };
  });

/**
 * After a successful password-reset-link password change, clears the
 * temporary-password requirement for the caller's OWN memberships through the
 * existing authorized RPC (keys on auth.uid()). Accepted only from a session
 * created by a recovery/OTP link, so an ordinary session cannot use it.
 */
export const completeRecoveryPasswordSetup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ cleared: number }> => {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { isRecoveryAccessToken } = await import("./orbiter-setup-status");
    const token = (getRequestHeader("authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!isRecoveryAccessToken(token))
      throw serverError("A password-reset session is required.", 403);
    const { data, error } = await context.supabase
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", context.userId)
      .eq("must_change_password", true);
    if (error) throw serverError(error.message, 400);
    let cleared = 0;
    const records = await loadMyArbiterIdentities(context.supabase);
    const organizations = new Set([
      ...(data ?? []).map((r: { organization_id: string }) => r.organization_id),
      ...(records ?? [])
        .filter((r) => r.must_change_password && !r.retired_at)
        .map((r) => r.organization_id),
    ]);
    for (const organizationId of organizations) {
      const result = await context.supabase.rpc("academy_complete_password_change", {
        _org_id: organizationId,
      });
      if (result.error) throw serverError(result.error.message, 400);
      if ((result.data as { cleared?: boolean } | null)?.cleared === true) cleared += 1;
    }
    return { cleared };
  });
