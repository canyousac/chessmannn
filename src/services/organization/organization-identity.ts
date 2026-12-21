/**
 * Pure helpers for organization identity (Phase 15.0).
 * No tournament logic lives here.
 */

export const FALLBACK_ORGANIZATION_NAME = "My Organization";

/** Tagline shown when the organization has no bespoke identity yet. */
export const ORGANIZATION_TAGLINE = "Tournament Management Platform";

/**
 * A placeholder name is one produced by the bootstrap RPC rather than chosen
 * by the organizer. Those users still need the onboarding prompt.
 */
export function isPlaceholderOrganizationName(name: string | null | undefined): boolean {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return true;
  if (trimmed.toLowerCase() === FALLBACK_ORGANIZATION_NAME.toLowerCase()) return true;
  return /'s organization$/i.test(trimmed);
}

/** Validates an organizer-provided organization name. */
export function normalizeOrganizationName(input: string): string {
  return input.trim().replace(/\s+/g, " ");
}

export function organizationNameError(input: string): string | null {
  const name = normalizeOrganizationName(input);
  if (name.length < 2) return "Enter at least 2 characters.";
  if (name.length > 80) return "Keep the name under 80 characters.";
  return null;
}

/** Initials used by the brand/profile avatars. */
export function initialsFor(value: string | null | undefined): string {
  const parts = (value ?? "")
    .trim()
    .split(/[\s@._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  const letters = parts.slice(0, 2).map((p) => p[0]!.toUpperCase());
  return letters.join("");
}
