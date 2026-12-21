/**
 * Server-only Supabase admin client (service role).
 *
 * Used exclusively for privileged Auth Admin work that has no user-level
 * equivalent — creating an Arbiter login account and looking that account up by
 * email. Every academy authorization decision still happens through the
 * caller's own client (RLS + the academy RPCs); this client never performs
 * ordinary application reads.
 *
 * The `.server.ts` suffix keeps the module out of every client bundle. Import it
 * lazily inside a server-function handler, never at module scope.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverError } from "@/lib/server-error";

/**
 * Resolves the service-role key from either environment name. Sandboxes and
 * previews may store it as EXT_SUPABASE_SERVICE_ROLE_KEY because SUPABASE_*
 * names are reserved there; Vercel deployments keep the original name.
 */
export function getServiceRoleKey(): string | null {
  return (
    process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? process.env["EXT_SUPABASE_SERVICE_ROLE_KEY"] ?? null
  );
}

export function getSupabaseAdmin(): SupabaseClient {
  const url =
    process.env["SUPABASE_URL"] ??
    process.env["VITE_SUPABASE_URL"] ??
    "https://pyknidivuojekpzfsylk.supabase.co";
  const serviceRoleKey = getServiceRoleKey();
  if (!url || !serviceRoleKey) {
    throw serverError(
      "Server is missing SUPABASE_SERVICE_ROLE_KEY, so Arbiter accounts cannot be created.",
      503,
    );
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
