import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { invalidateAuthorizationCache } from "@/services/academy/authorization-cache";
import type { OrgKind, OrgRole } from "@/integrations/supabase/types";
import { isAcademyAdmin, type AcademyRole } from "@/services/academy/academy-authorization";
import { serverError } from "@/lib/server-error";
import { loadMyArbiterIdentities } from "@/services/academy/arbiter-identity";
import { USER_ERRORS } from "@/lib/errors/user-error";
import {
  isPlaceholderOrganizationName,
  normalizeOrganizationName,
  organizationNameError,
} from "./organization-identity";

export interface CurrentOrganization {
  id: string;
  name: string;
  kind: OrgKind;
  role: OrgRole;
  /** Uploaded organization logo; null falls back to generated initials. */
  logoUrl: string | null;
  /** True when the name is still the auto-generated bootstrap placeholder. */
  needsOnboarding: boolean;
}

/**
 * Server-side idempotent bootstrap: ensures the caller has at least one
 * organization + owner membership. Returns metadata for the caller's active
 * organization. Client code must call this instead of inserting orgs directly.
 */
export const ensureOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CurrentOrganization> => {
    const { supabase, userEmail } = context;
    const defaultName = userEmail ? `${userEmail}'s Organization` : "My Organization";
    const { data, error } = await supabase.rpc("bootstrap_default_org", {
      _name: defaultName,
    });
    if (error) throw new Error(error.message);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error("bootstrap_default_org returned no row");
    // Bootstrap may have just created the membership row the guards read.
    invalidateAuthorizationCache(context.userId);
    const { data: orgRow } = await supabase
      .from("organizations")
      .select("logo_url")
      .eq("id", row.organization_id)
      .maybeSingle();
    return {
      id: row.organization_id,
      name: row.name,
      kind: row.kind,
      role: row.role,
      logoUrl: (orgRow as { logo_url?: string | null } | null)?.logo_url ?? null,
      needsOnboarding: isPlaceholderOrganizationName(row.name),
    };
  });

/**
 * Server helper (NOT a server function). Resolves the caller's active
 * organization as a metadata object. Multi-org support later swaps the
 * resolution strategy here without service-layer changes.
 */
export async function getCurrentOrganization(context: {
  supabase: import("@supabase/supabase-js").SupabaseClient;
  userId: string;
}): Promise<CurrentOrganization> {
  // Resolved once per user per short window instead of once per server
  // function: a single screen fires many org-scoped queries and each one used
  // to pay for this lookup separately. RLS still applies to every data query.
  return loadCurrentOrganization(context);
}

async function loadCurrentOrganization(context: {
  supabase: import("@supabase/supabase-js").SupabaseClient;
  userId: string;
}): Promise<CurrentOrganization> {
  const { data, error } = await context.supabase
    .from("organization_members")
    // LEFT join, never `organizations!inner(...)`: the organizations SELECT
    // policy is staff-only, so an inner join returned nothing for arbiters and
    // produced "No organization for current user" on every tournament read.
    .select("organization_id, role, created_at, organizations(id, name, kind, logo_url)")
    .eq("user_id", context.userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const records = await loadMyArbiterIdentities(context.supabase);
  const record = records
    ?.filter((r) => !r.retired_at)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  if (record && (!data || record.created_at < (data as { created_at: string }).created_at)) {
    const org = await context.supabase
      .from("organizations")
      .select("id,name,kind,logo_url")
      .eq("id", record.organization_id)
      .maybeSingle();
    if (org.error) throw new Error(org.error.message);
    return {
      id: record.organization_id,
      name: org.data?.name ?? "Academy",
      kind: org.data?.kind ?? "club",
      role: "orbiter" as unknown as OrgRole,
      logoUrl: org.data?.logo_url ?? null,
      needsOnboarding: false,
    };
  }
  if (!data) {
    throw new Error(
      "No organization for current user. Call ensureOrganization() before organizer queries.",
    );
  }
  const member = data as unknown as {
    organization_id: string;
    role: OrgRole;
    organizations?: { id: string; name: string; kind: OrgKind; logo_url: string | null } | null;
  };
  const org = member.organizations ?? null;
  return {
    id: member.organization_id,
    name: org?.name ?? "Academy",
    kind: org?.kind ?? "club",
    role: member.role,
    logoUrl: org?.logo_url ?? null,
    needsOnboarding: org ? isPlaceholderOrganizationName(org.name) : false,
  };
}

/**
 * Organization identity is academy-staff administration. Arbiters (and plain
 * members) are refused here before any write, mirroring the existing
 * `organizations_update_admin` RLS policy — the guard is defence in depth, not
 * a second permission system.
 */
function assertOrganizationAdmin(current: CurrentOrganization): void {
  if (!isAcademyAdmin(current.role as AcademyRole)) {
    throw serverError(USER_ERRORS.permission, 403);
  }
}

export const getMyOrganization = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => getCurrentOrganization(context));

/**
 * Renames the caller's active organization. RLS restricts the update to org
 * admins/owners, so no privileged client is needed.
 */
export const updateOrganizationName = createServerFn({ method: "POST" })
  .inputValidator((data: { name: string }) => {
    const error = organizationNameError(data?.name ?? "");
    if (error) throw new Error(error);
    return { name: normalizeOrganizationName(data.name) };
  })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context, data }): Promise<CurrentOrganization> => {
    const current = await getCurrentOrganization(context);
    assertOrganizationAdmin(current);
    const { error } = await context.supabase
      .from("organizations")
      .update({ name: data.name })
      .eq("id", current.id);
    if (error) throw new Error(error.message);
    invalidateAuthorizationCache(context.userId);
    return { ...current, name: data.name, needsOnboarding: false };
  });

/**
 * Sets (or clears) the organization logo URL. RLS restricts the update to org
 * admins/owners; the image itself lives in the `organization-logos` bucket.
 */
export const updateOrganizationLogo = createServerFn({ method: "POST" })
  .inputValidator((data: { logoUrl: string | null }) => {
    const url = data?.logoUrl ?? null;
    if (url !== null && !/^https?:\/\//i.test(url)) throw new Error("Invalid logo URL.");
    return { logoUrl: url };
  })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context, data }): Promise<CurrentOrganization> => {
    const current = await getCurrentOrganization(context);
    assertOrganizationAdmin(current);
    const { error } = await context.supabase
      .from("organizations")
      .update({ logo_url: data.logoUrl })
      .eq("id", current.id);
    if (error) throw new Error(error.message);
    invalidateAuthorizationCache(context.userId);
    return { ...current, logoUrl: data.logoUrl };
  });
