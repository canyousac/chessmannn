/** Existing external Supabase project's public, anon-level configuration. */
export const FALLBACK_SUPABASE_URL = "https://pyknidivuojekpzfsylk.supabase.co";
export const FALLBACK_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_BG9pgwWPZzxoh-Kjp5h0WQ_tcsmvG5f";

/** Resolve public credentials for server-side anonymous reads. */
export function getPublicSupabaseServerConfig() {
  return {
    url: process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? FALLBACK_SUPABASE_URL,
    key:
      process.env["SUPABASE_PUBLISHABLE_KEY"] ??
      process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
      FALLBACK_SUPABASE_PUBLISHABLE_KEY,
  };
}
