/**
 * Tournament-scoped human-facing registration numbers.
 *
 * Format: `<TOURNAMENT_CODE>-<SEQ4>` — e.g. `U12-0001`, `U14-0001`, `BLZ26-0002`.
 *
 * The sequence restarts at 1 for every tournament and is allocated by the
 * database (`public.registration_allocate_number`) inside the approval
 * transaction, backed by `tournament_registration_counters` and the
 * `unique (tournament_id, tournament_seq)` index. Nothing in the client ever
 * generates a number; the helpers here render, parse and derive only.
 *
 * The number is a display/reference identifier. `registrations.id` remains the
 * canonical internal identifier and the only value used by relationships, and
 * `public_token` remains the secret behind public URLs.
 */

/** Characters and length a tournament registration code may use. */
export const REGISTRATION_CODE_PATTERN = /^[A-Z0-9]{2,10}$/;
export const REGISTRATION_CODE_MAX_LENGTH = 10;
export const REGISTRATION_CODE_MIN_LENGTH = 2;
/** Zero padding of the per-tournament ordinal. */
export const REGISTRATION_SEQUENCE_PAD = 4;

/** Uppercases and strips anything that is not a safe code character. */
export function normalizeRegistrationCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, REGISTRATION_CODE_MAX_LENGTH);
}

export function isValidRegistrationCode(input: string): boolean {
  return REGISTRATION_CODE_PATTERN.test(input);
}

/**
 * Suggests a code from a tournament name: the initials of its words followed
 * by any digits it contains. "Under 12 Rapid" → "UR12", "Blitz 2026" → "B2026".
 *
 * Mirrored exactly by `public.tournament_derive_registration_code` in SQL. It
 * is a *suggestion* only: the value is stored once and never recomputed, so
 * renaming a tournament cannot change existing registration numbers.
 */
export function deriveRegistrationCode(name: string): string {
  const tokens = (name ?? "").toUpperCase().split(/[^A-Z0-9]+/);
  let letters = "";
  let digits = "";
  for (const token of tokens) {
    if (token === "") continue;
    if (/^[0-9]+$/.test(token)) {
      digits += token;
    } else if (letters.length < 5) {
      letters += token.replace(/[^A-Z]/g, "").slice(0, 1);
    }
  }
  digits = digits.slice(-4);

  let code = `${letters}${digits}`;
  if (code.length < REGISTRATION_CODE_MIN_LENGTH) {
    code = (name ?? "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 3);
  }
  code = code.slice(0, REGISTRATION_CODE_MAX_LENGTH);
  return code.length < REGISTRATION_CODE_MIN_LENGTH ? "REG" : code;
}

/**
 * Makes a derived code unique inside an organization: CODE, CODE2, CODE3...
 * Mirrors `public.tournament_pick_registration_code`.
 */
export function pickAvailableRegistrationCode(desired: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((c) => c.toUpperCase()));
  let stem = normalizeRegistrationCode(desired);
  if (stem.length < REGISTRATION_CODE_MIN_LENGTH) stem = "REG";
  for (let i = 1; i <= 999; i++) {
    const suffix = i === 1 ? "" : String(i);
    const candidate = `${stem.slice(0, REGISTRATION_CODE_MAX_LENGTH - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${stem.slice(0, 4)}${Date.now().toString().slice(-6)}`.slice(
    0,
    REGISTRATION_CODE_MAX_LENGTH,
  );
}

/** Renders `U12-0001` from a stored code and a per-tournament ordinal. */
export function formatTournamentRegistrationNumber(code: string, sequence: number): string {
  const normalized = normalizeRegistrationCode(code);
  if (!isValidRegistrationCode(normalized)) {
    throw new RangeError('"code" must be 2-10 characters of A-Z0-9');
  }
  if (!Number.isInteger(sequence) || sequence <= 0) {
    throw new RangeError('"sequence" must be a positive integer');
  }
  return `${normalized}-${String(sequence).padStart(REGISTRATION_SEQUENCE_PAD, "0")}`;
}

export interface ParsedRegistrationNumber {
  code: string;
  sequence: number;
}

/** Parses `U12-0001`. Returns null for anything else (including legacy `REG-000001`). */
export function parseRegistrationNumber(value: string): ParsedRegistrationNumber | null {
  const match = /^([A-Z0-9]{2,10})-(\d{4,})$/.exec(value.trim().toUpperCase());
  if (!match) return null;
  const code = match[1] as string;
  const sequence = Number(match[2]);
  if (!Number.isInteger(sequence) || sequence <= 0) return null;
  return { code, sequence };
}

/**
 * Picks the public registration number a consumer must display, from values
 * already stored on registration records. It never generates or rewrites a
 * number.
 *
 * - A tournament-scoped registration owns its number (`OPE-0001`).
 * - An event-level parent row has `tournament_id === null`; its tournament
 *   entries own the tournament-scoped numbers, so the first numbered entry
 *   wins. This is why an approved event parent's legacy `REG-000590` must
 *   never be shown in place of its entry's `OPE-0001`.
 * - A parent with no tournament entries (an event form that offers no
 *   tournament choice) keeps its own stored number.
 *
 * Mirrors `public.registration_canonical_number(uuid)` in SQL.
 */
export interface CanonicalRegistrationNumberInput {
  registration: {
    tournament_id: string | null;
    registration_number: string | null;
  };
  /** Child tournament entries of an event-level parent registration. */
  entries?: ReadonlyArray<{ registration_number: string | null }>;
}

export function resolveCanonicalRegistrationNumber(
  input: CanonicalRegistrationNumberInput,
): string | null {
  if (input.registration.tournament_id !== null) {
    return input.registration.registration_number ?? null;
  }
  for (const entry of input.entries ?? []) {
    if (entry.registration_number && parseRegistrationNumber(entry.registration_number)) {
      return entry.registration_number;
    }
  }
  return input.registration.registration_number ?? null;
}

/**
 * Pure model of the database allocator, used by tests and by nothing else:
 * `next_seq` is the value to hand out next, incremented atomically in SQL by a
 * single `INSERT .. ON CONFLICT DO UPDATE .. RETURNING` statement.
 */
export function allocateTournamentSequence(counters: Map<string, number>, tournamentId: string) {
  const next = counters.get(tournamentId) ?? 1;
  counters.set(tournamentId, next + 1);
  return next;
}
