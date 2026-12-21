/**
 * Environment aliasing for hosts that reserve the `SUPABASE_` / `VITE_` prefixes.
 *
 * This project talks to an existing, externally managed Supabase project. Some
 * runtimes (the Lovable preview/publish runtime) refuse to store secrets whose
 * names start with `SUPABASE_` or `VITE_`, so the same values are stored under
 * `SB_*` aliases there. On Vercel / local `.env` the canonical names are used
 * directly and this module is a no-op.
 *
 * Imported first by the server entry and the start instance so every
 * `process.env["SUPABASE_URL"]` read downstream resolves regardless of host.
 */
const ALIASES: Record<string, string> = {
  SUPABASE_URL: "SB_URL",
  SUPABASE_PUBLISHABLE_KEY: "SB_PUBLISHABLE_KEY",
  SUPABASE_PROJECT_ID: "SB_PROJECT_ID",
  SUPABASE_SERVICE_ROLE_KEY: "SB_SERVICE_ROLE_KEY",
  VITE_SUPABASE_URL: "SB_URL",
  VITE_SUPABASE_PUBLISHABLE_KEY: "SB_PUBLISHABLE_KEY",
  VITE_SUPABASE_PROJECT_ID: "SB_PROJECT_ID",
};

export function applyEnvAliases(): void {
  if (typeof process === "undefined" || !process.env) return;
  for (const [canonical, alias] of Object.entries(ALIASES)) {
    if (!process.env[canonical] && process.env[alias]) {
      process.env[canonical] = process.env[alias];
    }
  }
}

applyEnvAliases();
