/**
 * Username rules shared by the signup form and the server functions.
 *
 * Storage is always the normalized (lowercase, trimmed) value, and every
 * comparison uses it, so `Siva123` and `siva123` are the same username.
 */

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;
const USERNAME_PATTERN = /^[a-z0-9_]{3,30}$/;

/** Generic auth failure — identical for unknown identifier and wrong password. */
export const GENERIC_AUTH_ERROR = "Invalid username/email or password.";
export const USERNAME_TAKEN_ERROR = "Username is already taken.";

export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

export function isValidUsername(input: string): boolean {
  return USERNAME_PATTERN.test(normalizeUsername(input));
}

/** Human-readable reason, or null when the username is valid. */
export function usernameError(input: string): string | null {
  const value = normalizeUsername(input);
  if (value.length === 0) return "Username is required.";
  if (value.length < USERNAME_MIN || value.length > USERNAME_MAX) {
    return `Username must be ${USERNAME_MIN}–${USERNAME_MAX} characters.`;
  }
  if (!USERNAME_PATTERN.test(value)) {
    return "Username can only contain letters, numbers and underscores.";
  }
  return null;
}

/** Deterministic identifier classification: an email contains exactly one @. */
export function isEmailIdentifier(identifier: string): boolean {
  const value = identifier.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
