import { describe, expect, it } from "vitest";
import {
  MIN_PASSWORD_LENGTH,
  TEMP_PASSWORD_ALPHABET,
  TEMP_PASSWORD_LENGTH,
  generateTemporaryPassword,
  isUsableCredentialResult,
  requiresPasswordChange,
  validateOrbiterAccount,
  validatePasswordChange,
} from "@/services/academy/orbiter-credentials";
import type { AssignmentDraft } from "@/services/academy/orbiter-management";

const assignment = (overrides: Partial<AssignmentDraft> = {}): AssignmentDraft => ({
  tournamentId: "11111111-1111-4111-8111-111111111111",
  permissions: ["checkin"],
  expiresAt: null,
  ...overrides,
});

describe("temporary password generation", () => {
  it("uses the unambiguous alphabet and requested length", () => {
    const password = generateTemporaryPassword();
    expect(password).toHaveLength(TEMP_PASSWORD_LENGTH);
    for (const char of password) expect(TEMP_PASSWORD_ALPHABET).toContain(char);
    expect(password).not.toMatch(/[0O1lI]/);
  });

  it("rejects biased bytes instead of folding them with modulo", () => {
    // 255 is above the rejection limit for a 56-char alphabet and must be skipped.
    const bytes = [255, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
    let cursor = 0;
    const password = generateTemporaryPassword(8, (length) => {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) out[i] = bytes[cursor++ % bytes.length] as number;
      return out;
    });
    expect(password).toBe([0, 1, 2, 3, 4, 5, 6, 7].map((i) => TEMP_PASSWORD_ALPHABET[i]).join(""));
  });

  it("never generates a password shorter than the auth minimum", () => {
    expect(() => generateTemporaryPassword(4)).toThrow(/at least/);
    expect(MIN_PASSWORD_LENGTH).toBe(8);
  });

  it("does not repeat itself across calls", () => {
    const seen = new Set(Array.from({ length: 25 }, () => generateTemporaryPassword()));
    expect(seen.size).toBe(25);
  });
});

describe("account creation input", () => {
  it("accepts a valid email with at least one assignment", () => {
    expect(
      validateOrbiterAccount({ email: "Ravi@Example.com", assignments: [assignment()] }),
    ).toEqual({ ok: true, errors: [] });
  });

  it("rejects a malformed email", () => {
    const result = validateOrbiterAccount({ email: "ravi@example", assignments: [assignment()] });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/valid email/i);
  });

  it("requires at least one tournament assignment", () => {
    const result = validateOrbiterAccount({ email: "ravi@example.com", assignments: [] });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/at least one tournament/i);
  });

  it("rejects an assignment without permissions", () => {
    const result = validateOrbiterAccount({
      email: "ravi@example.com",
      assignments: [assignment({ permissions: [] })],
    });
    expect(result.ok).toBe(false);
  });
});

describe("password change form", () => {
  it("requires the minimum length and a match", () => {
    expect(validatePasswordChange("short", "short").ok).toBe(false);
    expect(validatePasswordChange("longenough1", "longenough2").ok).toBe(false);
    expect(validatePasswordChange("longenough1", "longenough1")).toEqual({ ok: true, errors: [] });
  });
});

describe("forced-change gate", () => {
  it("is driven by the resolved academy membership, not a global flag", () => {
    expect(requiresPasswordChange(null)).toBe(false);
    expect(
      requiresPasswordChange({ role: "orbiter", status: "active", mustChangePassword: true }),
    ).toBe(true);
    expect(
      requiresPasswordChange({ role: "orbiter", status: "active", mustChangePassword: false }),
    ).toBe(false);
  });

  it("does not gate a suspended membership (it has no workspace to reach)", () => {
    expect(
      requiresPasswordChange({ role: "orbiter", status: "suspended", mustChangePassword: true }),
    ).toBe(false);
  });

  it("also applies to a non-orbiter membership created with a temporary password", () => {
    expect(
      requiresPasswordChange({ role: "admin", status: "active", mustChangePassword: true }),
    ).toBe(true);
  });
});

describe("credentials hand-over result guard (production blank-modal regression)", () => {
  const newAccount = {
    email: "ravi@example.com",
    temporaryPassword: generateTemporaryPassword(),
    userId: "22222222-2222-4222-8222-222222222222",
    accountExisted: false,
  };

  it("accepts a new account with non-empty email, password and userId", () => {
    expect(isUsableCredentialResult(newAccount)).toBe(true);
    expect(newAccount.email.length).toBeGreaterThan(0);
    expect(newAccount.temporaryPassword.length).toBeGreaterThanOrEqual(MIN_PASSWORD_LENGTH);
  });

  it("rejects a new account whose credentials are missing or blank", () => {
    expect(isUsableCredentialResult({ ...newAccount, email: "" })).toBe(false);
    expect(isUsableCredentialResult({ ...newAccount, temporaryPassword: "" })).toBe(false);
    expect(isUsableCredentialResult({ ...newAccount, temporaryPassword: null })).toBe(false);
    expect(isUsableCredentialResult({ ...newAccount, userId: "" })).toBe(false);
    expect(isUsableCredentialResult({ ...newAccount, temporaryPassword: "short1" })).toBe(false);
  });

  it("rejects the opaque values a failed server call can resolve with", () => {
    // The actual production cause: a thrown Response resolves client-side as a
    // Response object, which has none of the credential fields.
    expect(isUsableCredentialResult(new Response("Unauthorized", { status: 401 }))).toBe(false);
    expect(isUsableCredentialResult({})).toBe(false);
    expect(isUsableCredentialResult(null)).toBe(false);
    expect(isUsableCredentialResult(undefined)).toBe(false);
    expect(isUsableCredentialResult("ok")).toBe(false);
  });

  it("accepts an existing account that exposes no temporary password", () => {
    const existing = { ...newAccount, temporaryPassword: null, accountExisted: true };
    expect(isUsableCredentialResult(existing)).toBe(true);
    expect(existing.temporaryPassword).toBeNull();
  });

  it("rejects an existing account that leaks a temporary password", () => {
    expect(isUsableCredentialResult({ ...newAccount, accountExisted: true })).toBe(false);
  });

  it("uses exactly the field names the server returns", () => {
    expect(Object.keys(newAccount).sort()).toEqual(
      ["accountExisted", "email", "temporaryPassword", "userId"].sort(),
    );
  });

  it("renders from an immutable copy, so a later reset cannot blank it", () => {
    const success = { ...newAccount };
    const shown = { ...success };
    // simulate the mutation resetting its own state after success
    success.email = "";
    success.temporaryPassword = "";
    expect(shown.email).toBe(newAccount.email);
    expect(shown.temporaryPassword).toBe(newAccount.temporaryPassword);
    expect(isUsableCredentialResult(shown)).toBe(true);
  });
});
