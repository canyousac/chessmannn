export const GOOGLE_GENERIC_ERROR = "Unable to sign in with Google. Please try again.";
export const GOOGLE_CANCELLED_ERROR = "Google sign-in was cancelled.";

/**
 * Builds the OAuth return URL from the *current* origin, so the user always
 * comes back to the same host (localhost, Vercel preview, or an academy
 * subdomain) they started from. The post-login destination travels along as
 * the `redirect` search param the /auth page already understands.
 */
export function googleRedirectUrl(redirect?: string, origin?: string): string {
  // Never hard-code a host: the origin is always read from the browser the
  // user started from (localhost:PORT, *.vercel.app, or an academy subdomain).
  const base = origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  if (!base) throw new Error(GOOGLE_GENERIC_ERROR);
  const url = new URL("/auth", base);
  // Only same-origin relative paths travel through the flow.
  if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) {
    url.searchParams.set("redirect", redirect);
  }
  return url.toString();
}

/** Maps a provider error/callback code to a safe, user-facing message. */
export function googleErrorMessage(code: string | null | undefined): string {
  if (!code) return GOOGLE_GENERIC_ERROR;
  const value = code.toLowerCase();
  if (value.includes("access_denied") || value.includes("cancel")) return GOOGLE_CANCELLED_ERROR;
  return GOOGLE_GENERIC_ERROR;
}

/**
 * Starts the Google OAuth flow using the project's existing Supabase client.
 * Resolves only on failure — on success the browser navigates to Google.
 */
export async function startGoogleSignIn(redirect?: string): Promise<void> {
  const { supabase } = await import("@/integrations/supabase/client");
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: googleRedirectUrl(redirect) },
  });
  if (error) throw new Error(GOOGLE_GENERIC_ERROR);
}
