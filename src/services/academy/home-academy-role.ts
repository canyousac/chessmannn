/**
 * Resolves the signed-in user's own (home) academy role before the workspace
 * shell first renders. Browser-only (the authenticated layout is ssr:false).
 *
 * The session JWT carries no membership, so this needs one read of the user's
 * own staff membership rows (RLS: own rows). It is awaited in the layout's
 * beforeLoad so the first sidebar render already has it, and memoized per
 * user so later navigations reuse the same promise (no repeat requests).
 * Mirrors bootstrap_default_org (earliest membership = active organization) so
 * the first render matches the final menu; an earliest Arbiter seat resolves
 * to null. Failures/timeouts also resolve to null (minimal menu).
 */
import { loadMyArbiterIdentities } from "./arbiter-identity";
import { supabase } from "@/integrations/supabase/client";
import {
  homeAcademyRoleFromMemberships,
  type HomeAcademyRole,
} from "@/services/academy/academy-authorization";

const LOOKUP_TIMEOUT_MS = 2500;
let cached: { userId: string; promise: Promise<HomeAcademyRole | null> } | null = null;

async function lookup(userId: string): Promise<HomeAcademyRole | null> {
  const { data, error } = await supabase
    .from("organization_members")
    .select("role,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) return null;
  const records = await loadMyArbiterIdentities(supabase);
  const earliest = records
    ?.filter((r) => !r.retired_at)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  if (earliest && (!data?.[0] || earliest.created_at < data[0].created_at)) return null;
  return homeAcademyRoleFromMemberships(data);
}

export function loadHomeAcademyRole(userId: string): Promise<HomeAcademyRole | null> {
  if (cached?.userId === userId) return cached.promise;
  const promise = Promise.race([
    lookup(userId).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS)),
  ]);
  cached = { userId, promise };
  // A failed/timed-out lookup is retried on the next navigation.
  void promise.then((role) => {
    if (role === null && cached?.promise === promise) cached = null;
  });
  return promise;
}

/**
 * Whether the signed-in user holds the global administrator role
 * (`user_roles.role = 'admin'`). RLS lets members read only their own rows,
 * so this is one cheap read. Memoized per user like the academy lookup, with
 * the same timeout and retry-on-failure behavior; a failed lookup resolves
 * to false (the nav link is convenience — servers re-check every mutation).
 */
let cachedAdmin: { userId: string; promise: Promise<boolean> } | null = null;

async function lookupGlobalAdmin(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .limit(1);
  if (error) return false;
  return (data ?? []).length > 0;
}

export function loadIsGlobalAdmin(userId: string): Promise<boolean> {
  if (cachedAdmin?.userId === userId) return cachedAdmin.promise;
  const promise = Promise.race([
    lookupGlobalAdmin(userId).catch(() => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), LOOKUP_TIMEOUT_MS)),
  ]);
  cachedAdmin = { userId, promise };
  void promise.then((isAdmin) => {
    if (!isAdmin && cachedAdmin?.promise === promise) cachedAdmin = null;
  });
  return promise;
}
