/**
 * Server-only helpers for identifier-based sign-in.
 *
 * The username -> email resolution happens exclusively here (service_role, via
 * `public.email_for_username`). The resolved email never leaves the server: the
 * password grant is also performed here and only the resulting session tokens
 * are returned to the browser.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverError } from "@/lib/server-error";

export function getPublishableServerClient(): SupabaseClient {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw serverError("Server is missing Supabase configuration.", 503);
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Returns the account email for a username, or null. Service role only. */
export async function emailForUsername(username: string): Promise<string | null> {
  const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.rpc("email_for_username", { _username: username });
  if (error) return null;
  return typeof data === "string" && data.length > 0 ? data : null;
}
