import type { ArbiterIdentity } from "./arbiter-identity";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  effectiveOrbiterStatus,
  type AcademyRole,
  type MemberStatus,
  type OrbiterAccessStatus,
} from "./academy-authorization";

export interface StaffDirectoryEntry {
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

interface StaffDirectoryContext {
  supabase: SupabaseClient;
}

/**
 * Loads the academy staff directory for ONE academy.
 *
 * organization_members has no foreign key to profiles (both reference
 * auth.users), so PostgREST cannot embed profiles from organization_members.
 * Profiles are therefore fetched in a second query, still under RLS
 * ("profiles_select_academy_admin"), which limits the read to members of an
 * academy the caller administers. Missing profile rows degrade to null name /
 * email instead of failing the whole list.
 *
 * The caller MUST have already asserted academy-admin access.
 */
export async function loadAcademyStaffDirectory(
  context: StaffDirectoryContext,
  academyId: string,
): Promise<StaffDirectoryEntry[]> {
  const { data, error } = await context.supabase
    .from("organization_members")
    .select("organization_id, user_id, role, status, created_at, updated_at")
    .eq("organization_id", academyId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);

  let memberRows = (data ?? []) as unknown as {
    organization_id: string;
    user_id: string;
    role: AcademyRole;
    status: MemberStatus | null;
    created_at: string;
    updated_at: string | null;
  }[];

  const records = await context.supabase
    .from("academy_arbiter_records")
    .select("*")
    .eq("organization_id", academyId)
    .is("retired_at", null);
  if (records.error && !["42P01", "PGRST205"].includes(records.error.code))
    throw new Error(records.error.message);
  if (!records.error)
    memberRows = [
      ...memberRows.filter((r) => r.role !== "orbiter"),
      ...((records.data ?? []) as ArbiterIdentity[]).map((r) => ({
        organization_id: r.organization_id,
        user_id: r.id,
        role: "orbiter" as const,
        status: r.status,
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
    ];
  const profileByUser = new Map<string, { display_name: string | null; email: string | null }>();
  const userIds = memberRows.map((row) => row.user_id);
  if (userIds.length > 0) {
    const { data: profileRows, error: profileError } = await context.supabase
      .from("profiles")
      .select("id, display_name, email")
      .in("id", userIds);
    if (profileError) throw new Error(profileError.message);
    for (const profile of (profileRows ?? []) as unknown as {
      id: string;
      display_name: string | null;
      email: string | null;
    }[]) {
      profileByUser.set(profile.id, {
        display_name: profile.display_name ?? null,
        email: profile.email ?? null,
      });
    }
  }

  const { data: accessRows, error: accessError } = await context.supabase
    .from("orbiter_tournament_access")
    .select("user_id, status, expires_at")
    .eq("organization_id", academyId);
  if (accessError) throw new Error(accessError.message);

  const liveByUser = new Map<string, number>();
  for (const row of (accessRows ?? []) as unknown as {
    user_id: string;
    status: OrbiterAccessStatus;
    expires_at: string | null;
  }[]) {
    if (effectiveOrbiterStatus({ status: row.status, expiresAt: row.expires_at }) !== "active") {
      continue;
    }
    liveByUser.set(row.user_id, (liveByUser.get(row.user_id) ?? 0) + 1);
  }

  return memberRows.map((row) => ({
    academyId: row.organization_id,
    userId: row.user_id,
    role: row.role,
    status: row.status ?? "active",
    displayName: profileByUser.get(row.user_id)?.display_name ?? null,
    email: profileByUser.get(row.user_id)?.email ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? row.created_at,
    activeAssignments: liveByUser.get(row.user_id) ?? 0,
  }));
}
