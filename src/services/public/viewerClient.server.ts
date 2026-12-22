import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getRequestHeader } from "@tanstack/react-start/server";

import { getPublicSupabaseServerConfig } from "@/integrations/supabase/config";

/** The caller's Supabase access token, when the browser attached one. */
export function requestAuthToken(): string {
  try {
    const header = getRequestHeader("authorization") ?? getRequestHeader("Authorization") ?? "";
    return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  } catch {
    return "";
  }
}

/**
 * Anon-key client that forwards the caller's own bearer token when present.
 * Reads stay RLS-scoped, while SECURITY DEFINER RPCs can resolve auth.uid()
 * for the viewer (used for per-user hype state). Never uses a service key.
 */
export function viewerClient(): SupabaseClient {
  const { url, key } = getPublicSupabaseServerConfig();
  const token = requestAuthToken();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
  });
}
