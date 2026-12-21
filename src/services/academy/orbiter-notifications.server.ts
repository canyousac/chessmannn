import type { SupabaseClient } from "@supabase/supabase-js";
import { effectiveOrbiterStatus } from "./academy-authorization";
import { deliverOrbiterEmail } from "./orbiter-email.server";
import type { OrbiterEmailDelivery } from "./orbiter-email";
import {
  resolveOrbiterSetupStatus,
  type OrbiterSetupDecision,
  type OrbiterSetupEvidence,
} from "./orbiter-setup-status";
import { RESET_PASSWORD_URL } from "@/lib/auth/password-recovery";

type AdminClient = SupabaseClient;

/**
 * Server-only evidence read (service role, AFTER the caller's academy-admin and
 * target checks). Returns booleans/counts only; no tokens or hashes leave here.
 */
export async function loadOrbiterSetupEvidence(
  admin: AdminClient,
  academyId: string,
  userId: string,
  mustChangePassword: boolean | null,
): Promise<{ evidence: OrbiterSetupEvidence; loginEmail: string | null }> {
  const [auth, audit, memberships] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin
      .from("academy_audit_log")
      .select("id")
      .eq("action", "orbiter_password_changed")
      .eq("actor_user_id", userId)
      .eq("target_user_id", userId)
      .limit(1),
    admin
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", userId)
      .neq("organization_id", academyId),
  ]);
  const user = auth.error ? null : (auth.data?.user ?? null);
  return {
    loginEmail: user?.email?.trim().toLowerCase() || null,
    evidence: {
      mustChangePassword,
      passwordChangedRecorded: audit.error ? null : (audit.data ?? []).length > 0,
      lastSignInAt: user ? (user.last_sign_in_at ?? null) : undefined,
      otherMembershipCount: memberships.error ? null : (memberships.data ?? []).length,
      providers: user ? (user.identities ?? []).map((identity) => identity.provider) : null,
    },
  };
}

async function shortHash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest).slice(0, 6), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Caller must pass the membership returned by assertAcademyAdmin. */
export async function sendCurrentOrbiterNotice(
  supabase: SupabaseClient,
  membership: { academyId: string; academyName: string },
  userId: string,
  kind: "access" | "corrected" | "added" = "access",
): Promise<OrbiterEmailDelivery> {
  // Read live targets BEFORE reserving a send, never use stale/client-supplied grants.
  const identity = await supabase
    .from("academy_arbiter_records")
    .select("auth_user_id,status,must_change_password,retired_at")
    .eq("organization_id", membership.academyId)
    .eq("id", userId)
    .maybeSingle();
  if (identity.error && !["42P01", "PGRST205"].includes(identity.error.code))
    throw new Error("Could not verify account association.");
  const authUserId = identity.error ? userId : identity.data?.auth_user_id;
  if (!authUserId) throw new Error("No account is associated with this Arbiter.");
  const [member, access] = await Promise.all([
    identity.error
      ? supabase
          .from("organization_members")
          .select("role, status, must_change_password")
          .eq("organization_id", membership.academyId)
          .eq("user_id", userId)
          .maybeSingle()
      : Promise.resolve({
          data: identity.data?.retired_at ? null : { ...identity.data, role: "orbiter" },
          error: null,
        }),
    supabase
      .from("orbiter_tournament_access")
      .select("event_id, tournament_id, status, expires_at")
      .eq("organization_id", membership.academyId)
      .eq("user_id", userId),
  ]);
  if (member.error || access.error) throw new Error("Could not load current Arbiter access.");
  if (member.data?.role !== "orbiter" || member.data?.status !== "active") {
    throw new Error("This Arbiter is not active in your academy.");
  }
  const targets = (access.data ?? [])
    .filter(
      (row) =>
        effectiveOrbiterStatus({ status: row.status, expiresAt: row.expires_at }) === "active",
    )
    .map((row) => ({ eventId: row.event_id, tournamentId: row.tournament_id }));
  if (targets.length === 0)
    return { status: "failed", kind, error: "No active assignments to announce." };

  const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = getSupabaseAdmin();
  const { evidence, loginEmail } = await loadOrbiterSetupEvidence(
    admin,
    membership.academyId,
    authUserId,
    typeof member.data.must_change_password === "boolean" ? member.data.must_change_password : null,
  );
  const setup: OrbiterSetupDecision = resolveOrbiterSetupStatus(evidence);

  const { data, error } = await supabase.rpc("academy_begin_orbiter_email", {
    _org_id: membership.academyId,
    _user_id: userId,
    _fingerprint: JSON.stringify({
      kind,
      setup: setup.status === "pending",
      targets: targets.map((target) => JSON.stringify(target)).sort(),
    }),
  });
  if (error)
    return {
      status: "failed",
      kind,
      setupStatus: setup.status,
      error: "Email could not be reserved. The access-email migration must be installed.",
    };
  const reservation = data as {
    allowed: boolean;
    attemptId?: string;
    email?: string;
    displayName?: string;
    error?: string;
  };
  if (!reservation.allowed || !reservation.attemptId || !reservation.email) {
    return {
      status: "failed",
      kind,
      setupStatus: setup.status,
      error: reservation.error ?? "Email could not be reserved.",
    };
  }
  const contactOnly = loginEmail !== null && loginEmail !== reservation.email;
  // Setup invitations go only to a CORRECTED contact address of a never-used account.
  const sendSetup = setup.status === "pending" && contactOnly;

  let outcome: OrbiterEmailDelivery;
  if (!loginEmail) {
    outcome = { status: "failed", kind, error: "Could not verify the existing sign-in account." };
  } else if (sendSetup) {
    outcome = await sendSetupInvitation({
      admin,
      supabase,
      membership,
      userId: authUserId,
      contactEmail: reservation.email,
      displayName: reservation.displayName ?? null,
      attemptId: reservation.attemptId,
      targets,
    });
  } else {
    outcome = await deliverOrbiterEmail({
      supabase,
      academyId: membership.academyId,
      academyName: membership.academyName,
      userId,
      email: reservation.email,
      displayName: reservation.displayName ?? null,
      kind,
      temporaryPassword: null,
      targets,
      contactOnly,
      needsPasswordSetup: setup.status === "pending",
      idempotencyKey: `orbiter-notice:${reservation.attemptId}`,
    });
  }
  const finished = await admin.rpc("academy_finish_orbiter_email", {
    _org_id: membership.academyId,
    _attempt_id: reservation.attemptId,
    _status: outcome.status,
    _error: outcome.error ?? null,
    _message_id: outcome.messageId ?? null,
  });
  if (finished.error)
    console.error("[arbiter-email] Could not record delivery outcome", finished.error.code);
  return { ...outcome, setupStatus: setup.status };
}

/**
 * Never-used, pending account only: move the SAME Auth user's sign-in email to
 * the corrected contact address, then create a single-use setup link for it and
 * send it there. Same user ID, memberships and grants; no new account.
 * Nothing is sent if the Auth update or link creation fails.
 */
async function sendSetupInvitation(input: {
  admin: AdminClient;
  supabase: SupabaseClient;
  membership: { academyId: string; academyName: string };
  userId: string;
  contactEmail: string;
  displayName: string | null;
  attemptId: string;
  targets: { eventId: string | null; tournamentId: string | null }[];
}): Promise<OrbiterEmailDelivery> {
  const { admin, userId, contactEmail } = input;
  const updated = await admin.auth.admin.updateUserById(userId, {
    email: contactEmail,
    // Organizer-corrected address of an account nobody has used; receipt is
    // proven when the single-use link sent to it is opened.
    email_confirm: true,
  });
  const newEmail = updated.error ? null : updated.data?.user?.email?.trim().toLowerCase();
  if (!newEmail || newEmail !== contactEmail || updated.data?.user?.id !== userId) {
    const taken = /already|exists|registered/i.test(updated.error?.message ?? "");
    return {
      status: "failed",
      kind: "setup",
      signInEmailUpdated: false,
      error: taken
        ? "This address already belongs to another account. Sign-in email unchanged; no setup email sent."
        : "The sign-in email could not be updated. Nothing was changed at sign-in and no setup email was sent.",
    };
  }
  const link = await admin.auth.admin.generateLink({
    type: "recovery",
    email: newEmail,
    options: { redirectTo: RESET_PASSWORD_URL },
  });
  const setupUrl = link.error ? null : (link.data?.properties?.action_link ?? null);
  if (!setupUrl || (link.data?.user?.id && link.data.user.id !== userId)) {
    return {
      status: "failed",
      kind: "setup",
      signInEmailUpdated: true,
      error: `Sign-in email updated to ${newEmail}, but the setup link could not be created. Use Resend access email to send sign-in instructions.`,
    };
  }
  const outcome = await deliverOrbiterEmail({
    supabase: input.supabase,
    academyId: input.membership.academyId,
    academyName: input.membership.academyName,
    userId,
    email: newEmail,
    displayName: input.displayName,
    kind: "setup",
    temporaryPassword: null,
    targets: input.targets,
    setupUrl,
    signInEmail: newEmail,
    // A newer link replaces the older one, so the key follows the link.
    idempotencyKey: `orbiter-setup:${input.attemptId}:${await shortHash(setupUrl)}`,
  });
  return { ...outcome, signInEmailUpdated: true };
}
