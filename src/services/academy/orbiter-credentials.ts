/**
 * Pure helpers for the admin-created Arbiter onboarding flow.
 *
 * Temporary passwords are generated here (no I/O, fully unit-testable), shown to
 * the admin exactly once, and never stored by the app: the only persisted state
 * is the membership-level `must_change_password` flag.
 */
import { normalizeEmail, validateAssignments } from "./orbiter-management";
import type { AssignmentDraft, ValidationResult } from "./orbiter-management";

/** Ambiguous glyphs (0/O, 1/l/I, etc.) are excluded so credentials can be read aloud. */
export const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export const TEMP_PASSWORD_LENGTH = 14;
/** Supabase Auth's default minimum; also the floor we accept on the change screen. */
export const MIN_PASSWORD_LENGTH = 8;

export type RandomBytes = (length: number) => Uint8Array;

const cryptoRandomBytes: RandomBytes = (length) =>
  globalThis.crypto.getRandomValues(new Uint8Array(length));

/**
 * Generates a temporary password from a uniform sample of the alphabet.
 * Rejection sampling keeps the distribution unbiased (no modulo skew).
 */
export function generateTemporaryPassword(
  length: number = TEMP_PASSWORD_LENGTH,
  randomBytes: RandomBytes = cryptoRandomBytes,
): string {
  if (!Number.isInteger(length) || length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Temporary password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  const alphabet = TEMP_PASSWORD_ALPHABET;
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  let out = "";
  while (out.length < length) {
    const bytes = randomBytes(length);
    for (const byte of bytes) {
      if (byte >= limit) continue;
      out += alphabet[byte % alphabet.length];
      if (out.length === length) break;
    }
  }
  return out;
}

export interface OrbiterAccountInput {
  email: string;
  assignments: AssignmentDraft[];
}

/** Same rules as the previous invite flow: a real email plus valid assignments. */
export function validateOrbiterAccount(input: OrbiterAccountInput): ValidationResult {
  const errors: string[] = [];
  const email = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    errors.push("Enter a valid email address for the Arbiter account.");
  }
  const assignments = validateAssignments(input.assignments, { requireAtLeastOne: true });
  if (!assignments.ok) errors.push(...assignments.errors);
  return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
}

/** Client-side check for the forced password change screen. */
export function validatePasswordChange(password: string, confirmation: string): ValidationResult {
  const errors: string[] = [];
  if (password.length < MIN_PASSWORD_LENGTH) {
    errors.push(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password !== confirmation) errors.push("Both passwords must match.");
  return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
}

export interface PasswordGateState {
  role: string | null | undefined;
  status: string | null | undefined;
  mustChangePassword: boolean | null | undefined;
}

/** Shape the credentials hand-over screen renders from. */
export interface CredentialResult {
  email: string;
  temporaryPassword: string | null;
  userId: string;
  accountExisted: boolean;
}

/**
 * A failed server function can reach the client as an opaque object (for
 * example a `Response`), which would otherwise render an empty "account
 * created" panel. Both the server and the UI validate the result with this
 * guard, so a success state is impossible without usable credentials.
 */
export function isUsableCredentialResult(value: unknown): value is CredentialResult {
  if (value === null || typeof value !== "object" || value instanceof Response) return false;
  const candidate = value as Partial<CredentialResult>;
  if (typeof candidate.email !== "string" || candidate.email.trim() === "") return false;
  if (typeof candidate.userId !== "string" || candidate.userId.trim() === "") return false;
  if (typeof candidate.accountExisted !== "boolean") return false;
  if (candidate.accountExisted) return candidate.temporaryPassword == null;
  return (
    typeof candidate.temporaryPassword === "string" &&
    candidate.temporaryPassword.length >= MIN_PASSWORD_LENGTH
  );
}

/**
 * The forced-change gate is driven by the CURRENT academy membership that was
 * resolved for this session — not by a global scan for the flag — so a person
 * with memberships in several academies is only stopped for the academy they
 * are actually working in.
 */
export function requiresPasswordChange(membership: PasswordGateState | null | undefined): boolean {
  if (!membership) return false;
  if (membership.status !== "active") return false;
  return membership.mustChangePassword === true;
}
