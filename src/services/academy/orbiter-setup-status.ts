/**
 * Pure decision: has an Arbiter finished INITIAL password setup?
 *
 * Supabase Auth has no "setup complete" flag, so this combines independent
 * server-read evidence and never guesses:
 *  - membership.must_change_password (set when an organizer provisions a
 *    temporary password; cleared only by the user's own authenticated RPC)
 *  - an `orbiter_password_changed` audit event (written by that same RPC)
 *  - Auth last_sign_in_at (any session ever issued for the account)
 *  - other academy memberships or non-email identities (account used elsewhere)
 *
 * "pending" needs ALL positive evidence that nobody has ever used the account.
 * "complete" needs a recorded self-service password change, or a sign-in with
 * the flag already cleared. Anything contradictory or missing is "unknown".
 */

export type OrbiterSetupStatus = "pending" | "complete" | "unknown";

export interface OrbiterSetupEvidence {
  /** null = membership flag could not be read. */
  mustChangePassword: boolean | null;
  /** null = audit log could not be read. */
  passwordChangedRecorded: boolean | null;
  /** undefined = Auth user could not be read; null = never signed in. */
  lastSignInAt: string | null | undefined;
  /** null = could not be read. */
  otherMembershipCount: number | null;
  /** Auth identity providers; null = could not be read. */
  providers: string[] | null;
}

export interface OrbiterSetupDecision {
  status: OrbiterSetupStatus;
  /** Machine-readable evidence notes (no secrets, safe to show organizers). */
  reasons: string[];
}

export function resolveOrbiterSetupStatus(e: OrbiterSetupEvidence): OrbiterSetupDecision {
  const missing: string[] = [];
  if (e.mustChangePassword === null) missing.push("membership_flag_unreadable");
  if (e.passwordChangedRecorded === null) missing.push("audit_unreadable");
  if (e.lastSignInAt === undefined) missing.push("auth_user_unreadable");
  if (e.otherMembershipCount === null) missing.push("memberships_unreadable");
  if (e.providers === null) missing.push("identities_unreadable");

  // Positive completion evidence wins even if other reads failed.
  // A recorded self-service change means initial setup happened at least once;
  // a later organizer reset is a recovery case, not a first-time invitation.
  if (e.passwordChangedRecorded === true) {
    return { status: "complete", reasons: ["password_change_recorded"] };
  }
  if (typeof e.lastSignInAt === "string" && e.mustChangePassword === false) {
    return { status: "complete", reasons: ["signed_in_with_flag_cleared"] };
  }
  if (missing.length > 0) return { status: "unknown", reasons: missing };

  const nonEmail = (e.providers ?? []).filter((p) => p !== "email");
  const pending =
    e.mustChangePassword === true &&
    e.passwordChangedRecorded === false &&
    e.lastSignInAt === null &&
    e.otherMembershipCount === 0 &&
    nonEmail.length === 0;
  if (pending) return { status: "pending", reasons: ["never_signed_in_temporary_password"] };

  const reasons: string[] = [];
  if (e.mustChangePassword === false) reasons.push("flag_cleared_without_recorded_change");
  if (typeof e.lastSignInAt === "string") reasons.push("has_signed_in");
  if ((e.otherMembershipCount ?? 0) > 0) reasons.push("other_memberships");
  if (nonEmail.length > 0) reasons.push("non_email_identity");
  return { status: "unknown", reasons };
}

/**
 * True only for an access token whose authentication method is a recovery/OTP
 * link. The signature is verified by the auth middleware before this runs;
 * this only reads the already-verified payload's `amr`.
 */
export function isRecoveryAccessToken(token: string): boolean {
  const part = token.split(".")[1];
  if (!part) return false;
  try {
    const json = atob(
      part
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(part.length / 4) * 4, "="),
    );
    const payload = JSON.parse(json) as { amr?: unknown };
    return (
      Array.isArray(payload.amr) &&
      payload.amr.some(
        (entry: unknown) =>
          typeof entry === "object" &&
          entry !== null &&
          "method" in entry &&
          ((entry as { method: unknown }).method === "recovery" ||
            (entry as { method: unknown }).method === "otp"),
      )
    );
  } catch {
    return false;
  }
}
