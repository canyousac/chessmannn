import { describe, expect, it } from "vitest";
import {
  isRecoveryAccessToken,
  resolveOrbiterSetupStatus,
} from "@/services/academy/orbiter-setup-status";
import { renderOrbiterEmail } from "@/services/academy/orbiter-email";

const pendingEvidence = {
  mustChangePassword: true,
  passwordChangedRecorded: false,
  lastSignInAt: null,
  otherMembershipCount: 0,
  providers: ["email"],
};

describe("arbiter initial setup status", () => {
  it("is pending only when the account was never used", () => {
    expect(resolveOrbiterSetupStatus(pendingEvidence).status).toBe("pending");
  });
  it("is complete after a recorded self-service password change", () => {
    expect(
      resolveOrbiterSetupStatus({ ...pendingEvidence, passwordChangedRecorded: true }).status,
    ).toBe("complete");
  });
  it("is complete when signed in with the flag cleared", () => {
    expect(
      resolveOrbiterSetupStatus({
        ...pendingEvidence,
        mustChangePassword: false,
        lastSignInAt: "2026-01-01T00:00:00Z",
      }).status,
    ).toBe("complete");
  });
  it("is unknown when the membership flag alone suggests pending but the account signed in", () => {
    expect(
      resolveOrbiterSetupStatus({ ...pendingEvidence, lastSignInAt: "2026-01-01T00:00:00Z" })
        .status,
    ).toBe("unknown");
  });
  it("is unknown when the flag is cleared without a recorded change", () => {
    expect(
      resolveOrbiterSetupStatus({ ...pendingEvidence, mustChangePassword: false }).status,
    ).toBe("unknown");
  });
  it("is unknown when evidence cannot be read", () => {
    const d = resolveOrbiterSetupStatus({ ...pendingEvidence, lastSignInAt: undefined });
    expect(d.status).toBe("unknown");
    expect(d.reasons).toContain("auth_user_unreadable");
  });
  it("is unknown for accounts used in another academy or via Google", () => {
    expect(resolveOrbiterSetupStatus({ ...pendingEvidence, otherMembershipCount: 1 }).status).toBe(
      "unknown",
    );
    expect(
      resolveOrbiterSetupStatus({ ...pendingEvidence, providers: ["email", "google"] }).status,
    ).toBe("unknown");
  });
});

describe("setup invitation email", () => {
  const base = {
    kind: "setup" as const,
    email: "fixed@example.com",
    academyName: "Club",
    loginUrl: "https://chessmanager.in/auth",
    eventNames: ["Open"],
    tournamentNames: [],
    setupUrl: "https://x.supabase.co/auth/v1/verify?token=abc&type=recovery",
    signInEmail: "typo@example.com",
  };
  it("carries the secure link and sign-in email, never a password", () => {
    const mail = renderOrbiterEmail({ ...base, temporaryPassword: "Secret12345" });
    expect(mail.text).toContain(base.setupUrl);
    expect(mail.text).toContain("typo@example.com");
    expect(mail.html).not.toContain("Secret12345");
  });
  it("refuses to render without a link", () => {
    expect(() => renderOrbiterEmail({ ...base, setupUrl: null })).toThrow();
  });

  it("labels the contact address and the unchanged sign-in email separately", () => {
    const mail = renderOrbiterEmail(base);
    expect(mail.text).toContain("Contact email (where this message was sent): fixed@example.com");
    expect(mail.text).toContain("Sign-in email (use this to sign in): typo@example.com");
    expect(mail.html).toContain("your sign-in email has not been changed");
  });

  it("tells the arbiter to sign in with the corrected address when they match", () => {
    const mail = renderOrbiterEmail({ ...base, signInEmail: "fixed@example.com" });
    expect(mail.text).toContain(
      "Your sign-in email is now this corrected address: fixed@example.com",
    );
    expect(mail.text).toContain("sign in with this account email: fixed@example.com");
    expect(mail.text).not.toContain("typo@example.com");
  });
});

describe("password-setup completion gate", () => {
  const token = (amr: unknown) =>
    `h.${btoa(JSON.stringify({ sub: "u", amr })).replace(/=+$/, "")}.s`;
  it("accepts only recovery/OTP-link sessions", () => {
    expect(isRecoveryAccessToken(token([{ method: "recovery", timestamp: 1 }]))).toBe(true);
    expect(isRecoveryAccessToken(token([{ method: "otp", timestamp: 1 }]))).toBe(true);
    expect(isRecoveryAccessToken(token([{ method: "password", timestamp: 1 }]))).toBe(false);
    expect(isRecoveryAccessToken(token(undefined))).toBe(false);
    expect(isRecoveryAccessToken("garbage")).toBe(false);
  });
});
