/**
 * Tournament Player Display configuration (single source of truth on the client).
 *
 * The authoritative resolution lives in SQL
 * (`public.tournament_player_fields`, migrations 20260832000000 /
 * 20260833000000) so the organizer roster, the public pages and every report
 * agree by construction. This module only:
 *   - names the configurable player-identity attributes,
 *   - mirrors the resolution rule as a pure function (used for tests and as a
 *     fallback when the RPC is unavailable),
 *   - turns a field list into a visibility record for table components.
 *
 * Rules that are NOT configurable:
 *   - Player name is always displayed.
 *   - Email and phone are never display columns (organizer or public).
 *   - Tournament-calculation columns (score, W/D/L, tiebreaks, rank) are
 *     result columns, never player-profile columns, and are never hidden here.
 *   - Visibility is NEVER inferred from player data: `rating === 0` is a
 *     legitimate value, not a signal that rating is unused.
 */

import { CHECK_IN_METHOD_LABELS, type CheckInMethod } from "@/lib/checkin/attendance";

/** Configurable player-identity attributes. */
export const TOURNAMENT_PLAYER_FIELDS = [
  "registration_number",
  "rating",
  "federation",
  "club",
  "gender",
  "dob",
  "external_id",
  "check_in_status",
  "checked_in_time",
  "check_in_method",
] as const;
export type TournamentPlayerField = (typeof TOURNAMENT_PLAYER_FIELDS)[number];

/**
 * Attributes that may appear on public tournament pages/reports. The remaining
 * configurable attributes are organizer-only: they are personal data and are
 * never projected through the public API, however the tournament is configured.
 */
export const PUBLIC_TOURNAMENT_PLAYER_FIELDS: readonly TournamentPlayerField[] = [
  "registration_number",
  "rating",
  "federation",
  "club",
  "check_in_status",
  "checked_in_time",
  "check_in_method",
];

/** Fields that must never become display columns anywhere. */
export const FORBIDDEN_PLAYER_DISPLAY_FIELDS: readonly string[] = ["email", "phone"];

/** Behaviour for tournaments with no registration configuration at all. */
export const DEFAULT_TOURNAMENT_PLAYER_FIELDS: readonly TournamentPlayerField[] = [
  "registration_number",
  "rating",
  "federation",
];

/** Recommended configuration offered in the organizer UI. */
export const RECOMMENDED_TOURNAMENT_PLAYER_FIELDS = DEFAULT_TOURNAMENT_PLAYER_FIELDS;

export const TOURNAMENT_PLAYER_FIELD_LABELS: Record<TournamentPlayerField, string> = {
  registration_number: "Registration number",
  rating: "Rating",
  federation: "Federation",
  club: "Club",
  gender: "Gender",
  dob: "Date of birth",
  external_id: "External ID",
  check_in_status: "Check-in status",
  checked_in_time: "Checked-in time",
  check_in_method: "Check-in method",
};

export const TOURNAMENT_PLAYER_FIELD_DESCRIPTIONS: Record<TournamentPlayerField, string> = {
  registration_number: "Unique tournament identifier such as UCACT-0001.",
  rating: "Player rating used for tournament seeding and standings.",
  federation: "Federation/FIDE identifier or federation value.",
  club: "Player's chess club.",
  gender: "Player gender. Organizer views only.",
  dob: "Player date of birth. Organizer views only.",
  external_id: "Organizer-defined external player identifier. Organizer views only.",
  check_in_status: "Shows whether the player has checked in.",
  checked_in_time: "Shows when the player checked in.",
  check_in_method: "Shows the method used to check in.",
};

export interface TournamentPlayerFieldVisibility {
  /** Player name is always displayed and cannot be disabled. */
  name: true;
  registrationNumber: boolean;
  rating: boolean;
  federation: boolean;
  club: boolean;
  gender: boolean;
  dob: boolean;
  externalId: boolean;
  checkInStatus: boolean;
  checkedInTime: boolean;
  checkInMethod: boolean;
}

export interface PlayerFieldResolutionSource {
  /** `tournaments.player_fields`; null/undefined means "not configured". */
  explicit?: readonly string[] | null;
  /**
   * Field types of the tournament's registration form fields. `null` means the
   * tournament has no registration form; `[]` means it has one that collects
   * none of the contextual attributes.
   */
  formFieldTypes?: readonly string[] | null;
}

function isField(value: string): value is TournamentPlayerField {
  return (TOURNAMENT_PLAYER_FIELDS as readonly string[]).includes(value);
}

/** Pure mirror of `public.tournament_player_fields`. */
export function resolveTournamentPlayerFields(
  source: PlayerFieldResolutionSource,
): TournamentPlayerField[] {
  const explicit = source.explicit;
  if (explicit != null) return TOURNAMENT_PLAYER_FIELDS.filter((f) => explicit.includes(f));

  const formTypes = source.formFieldTypes;
  if (formTypes != null) {
    // Registration numbers were always rendered before this setting existed.
    return TOURNAMENT_PLAYER_FIELDS.filter(
      (f) => f === "registration_number" || formTypes.includes(f),
    );
  }

  return [...DEFAULT_TOURNAMENT_PLAYER_FIELDS];
}

/** Normalizes an organizer selection into a storable, allowed field list. */
export function normalizePlayerFields(fields: readonly string[]): TournamentPlayerField[] {
  return TOURNAMENT_PLAYER_FIELDS.filter((f) => fields.includes(f));
}

/** Drops organizer-only attributes; used for every public surface. */
export function publicPlayerFields(fields: readonly string[]): TournamentPlayerField[] {
  return normalizePlayerFields(fields).filter((f) => PUBLIC_TOURNAMENT_PLAYER_FIELDS.includes(f));
}

/**
 * The single decision every player table consumes. Accepts either the resolved
 * field list (from the server) or a resolution source.
 */
export function getTournamentPlayerFieldVisibility(
  fields: readonly string[] | null | undefined | PlayerFieldResolutionSource,
): TournamentPlayerFieldVisibility {
  const resolved: readonly string[] = Array.isArray(fields)
    ? (fields as readonly string[])
    : fields == null
      ? [...DEFAULT_TOURNAMENT_PLAYER_FIELDS]
      : resolveTournamentPlayerFields(fields as PlayerFieldResolutionSource);

  return {
    name: true,
    registrationNumber: resolved.includes("registration_number"),
    rating: resolved.includes("rating"),
    federation: resolved.includes("federation"),
    club: resolved.includes("club"),
    gender: resolved.includes("gender"),
    dob: resolved.includes("dob"),
    externalId: resolved.includes("external_id"),
    checkInStatus: resolved.includes("check_in_status"),
    checkedInTime: resolved.includes("checked_in_time"),
    checkInMethod: resolved.includes("check_in_method"),
  };
}

/** Visibility for public surfaces: organizer-only attributes are always off. */
export function getPublicPlayerFieldVisibility(
  fields: readonly string[] | null | undefined,
): TournamentPlayerFieldVisibility {
  const resolved =
    fields == null ? [...DEFAULT_TOURNAMENT_PLAYER_FIELDS] : publicPlayerFields(fields);
  return getTournamentPlayerFieldVisibility(publicPlayerFields(resolved));
}

/** Placeholder shown for an enabled-but-missing value. `0` is a real value. */
export const MISSING_VALUE = "—";

export function formatPlayerFieldValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return MISSING_VALUE;
  if (typeof value === "string" && value.trim() === "") return MISSING_VALUE;
  return String(value);
}

/** Attributes projecting the canonical check-in record. Default OFF. */
export const CHECK_IN_DISPLAY_FIELDS: readonly TournamentPlayerField[] = [
  "check_in_status",
  "checked_in_time",
  "check_in_method",
];

export function usesCheckInDisplay(fields: readonly string[] | null | undefined): boolean {
  if (!fields) return false;
  return CHECK_IN_DISPLAY_FIELDS.some((f) => fields.includes(f));
}

export const CHECKED_IN_LABEL = "Checked in";
export const NOT_CHECKED_IN_LABEL = "Not checked in";

export function formatCheckInStatus(checkedIn: boolean | null | undefined): string {
  return checkedIn ? CHECKED_IN_LABEL : NOT_CHECKED_IN_LABEL;
}

/** Readable date/time consistent with the rest of the application. */
export function formatCheckedInTime(value: string | null | undefined): string {
  if (!value) return MISSING_VALUE;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return MISSING_VALUE;
  return date.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Canonical stored methods only (registration_checkins.method). */
export function formatCheckInMethod(method: string | null | undefined): string {
  if (!method) return MISSING_VALUE;
  return CHECK_IN_METHOD_LABELS[method as CheckInMethod] ?? MISSING_VALUE;
}
