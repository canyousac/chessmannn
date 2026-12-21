import { createClient } from "@supabase/supabase-js";
import { FALLBACK_SUPABASE_PUBLISHABLE_KEY, FALLBACK_SUPABASE_URL } from "./config";
import { trackRecoverySession } from "@/lib/auth/recovery-session";

// Browser client for the existing, externally managed Supabase project.
// These two values are publishable (anon-level) and are safe in the bundle.
// `VITE_SUPABASE_*` from .env / the host takes precedence when present.
const url = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
  FALLBACK_SUPABASE_URL) as string;
const key = ((import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  FALLBACK_SUPABASE_PUBLISHABLE_KEY) as string;

export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: "gambit-auth",
  },
});

trackRecoverySession(supabase);
