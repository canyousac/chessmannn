import { z } from "zod";

export const RESET_PASSWORD_URL = "https://chessmanager.in/reset-password";
export const RESET_CONFIRMATION =
  "If an account exists for that email address, you’ll receive a password reset link. Check your inbox and spam folder.";
export const RESEND_DELAY_SECONDS = 60;

export function recoveryEmailError(email: string): string | null {
  return z.email().safeParse(email.trim()).success ? null : "Enter a valid email address.";
}

export interface RecoveryEvidence {
  userId: string;
  sessionId: string;
  expiresAt: number;
}

/** SDK recovery evidence must match independently verified claims and user identity. */
export function hasRecoveryClaims(
  claims: Record<string, unknown>,
  userId: string,
  evidence: RecoveryEvidence | null,
  now = Date.now(),
): boolean {
  return (
    evidence !== null &&
    evidence.expiresAt > now &&
    evidence.userId === userId &&
    claims.sub === userId &&
    claims.session_id === evidence.sessionId &&
    Array.isArray(claims.amr) &&
    claims.amr.some(
      (entry: unknown) =>
        typeof entry === "object" &&
        entry !== null &&
        "method" in entry &&
        (entry.method === "otp" || entry.method === "recovery"),
    )
  );
}

export function cleanRecoveryUrl(href: string): string {
  const url = new URL(href);
  for (const key of [
    "code",
    "type",
    "token",
    "token_hash",
    "access_token",
    "refresh_token",
    "expires_in",
    "expires_at",
    "token_type",
    "error",
    "error_code",
    "error_description",
    "flow_id",
  ]) {
    url.searchParams.delete(key);
  }
  return url.pathname + url.search;
}
