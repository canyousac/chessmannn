import type { SupabaseClient } from "@supabase/supabase-js";
import type { RecoveryEvidence } from "./password-recovery";

const STORAGE_KEY = "chessmanager.password-recovery";
const RECOVERY_WINDOW_MS = 30 * 60 * 1000;

export function clearRecoveryEvidence() {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* Storage may be blocked. */
  }
}

export function readRecoveryEvidence(): RecoveryEvidence | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "null");
    if (
      value &&
      typeof value.userId === "string" &&
      typeof value.sessionId === "string" &&
      typeof value.expiresAt === "number"
    )
      return value;
  } catch {
    /* Missing or malformed evidence is never accepted. */
  }
  return null;
}

/** Subscribe at client creation so a recovery callback cannot beat React hydration.
 * Stores no token. The parsed ID is only correlation data; getClaims/getUser verify it later.
 */
export function trackRecoverySession(client: SupabaseClient) {
  client.auth.onAuthStateChange((event, session) => {
    if (typeof window === "undefined") return;
    if (event === "SIGNED_OUT" || event === "SIGNED_IN") {
      clearRecoveryEvidence();
      return;
    }
    if (event !== "PASSWORD_RECOVERY" || !session) return;
    try {
      const segment = session.access_token.split(".")[1];
      if (!segment) return;
      const claims = JSON.parse(atob(segment.replace(/-/g, "+").replace(/_/g, "/")));
      if (typeof claims.session_id !== "string") return;
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          userId: session.user.id,
          sessionId: claims.session_id,
          expiresAt: Date.now() + RECOVERY_WINDOW_MS,
        } satisfies RecoveryEvidence),
      );
    } catch {
      clearRecoveryEvidence();
    }
  });
}
