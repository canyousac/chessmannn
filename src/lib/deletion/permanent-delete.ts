/**
 * Pure rules for permanent (cascade) deletion of Events, Tournaments and
 * Registration forms.
 *
 * Permanent deletion is irreversible and now also removes dependent data that
 * used to block it (sign-ups, payment records). The safeguard is no longer a
 * refusal but an explicit, case-sensitive typed confirmation: the organizer
 * must type `DELETE` — the UI keeps the destructive button disabled until then
 * and the server refuses a request that does not carry the same confirmation.
 *
 * Input is compared verbatim: no trimming, no case folding. `delete`,
 * `Delete`, `DELET` and `DELETE ` are all invalid.
 *
 * What is never deleted, at any level: the organization's global player
 * directory, club memberships and player avatars. Only participation rows,
 * which reference players with `ON DELETE RESTRICT`, are removed.
 */

export const PERMANENT_DELETE_KEYWORD = "DELETE";

/** Exact, case-sensitive, untrimmed match against `DELETE`. */
export function isPermanentDeleteConfirmed(input: string | null | undefined): boolean {
  return input === PERMANENT_DELETE_KEYWORD;
}

/** Real dependency counts, read from the database — never hardcoded. */
export interface DeletionImpact {
  tournaments: number;
  rounds: number;
  pairings: number;
  registrationForms: number;
  registrations: number;
  payments: number;
}

export const EMPTY_DELETION_IMPACT: DeletionImpact = {
  tournaments: 0,
  rounds: 0,
  pairings: 0,
  registrationForms: 0,
  registrations: 0,
  payments: 0,
};

export const PLAYERS_PRESERVED_NOTE = "Players in your organization will NOT be deleted.";

export const CANNOT_BE_UNDONE = "This action cannot be undone.";

const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

/** `2 tournaments`, `1 payment record`. */
export function countPhrase(count: number, one: string, many?: string): string {
  return `${count} ${plural(count, one, many)}`;
}

/** Itemized scope list for the dialog; zero-count rows are omitted. */
export function deletionImpactLines(impact: DeletionImpact): string[] {
  const rows: [string, number][] = [
    ["Tournaments", impact.tournaments],
    ["Rounds", impact.rounds],
    ["Pairings", impact.pairings],
    ["Registration forms", impact.registrationForms],
    ["Registrations", impact.registrations],
    ["Payments", impact.payments],
  ];
  return rows.filter(([, value]) => value > 0).map(([label, value]) => `${label}: ${value}`);
}

/**
 * Explicit money/sign-up warning. Payment data is never removed silently, so
 * whenever payments exist the dialog must say so in words.
 */
export function paymentWarningSentence(impact: DeletionImpact): string | null {
  const parts: string[] = [];
  if (impact.registrations > 0) parts.push(countPhrase(impact.registrations, "registration"));
  if (impact.payments > 0) parts.push(countPhrase(impact.payments, "payment record"));
  if (parts.length === 0) return null;
  const list = parts.join(" and ");
  return `${list} will also be permanently deleted.`;
}

export function tournamentDeletionSentence(): string {
  return "This will permanently delete the tournament and all of its tournament data, including rounds, pairings and results.";
}

export function eventDeletionSentence(impact: DeletionImpact): string {
  const parts = [
    countPhrase(impact.tournaments, "tournament"),
    countPhrase(impact.registrationForms, "registration form"),
    countPhrase(impact.registrations, "submission"),
    countPhrase(impact.payments, "payment record"),
  ];
  const last = parts[parts.length - 1];
  const list = `${parts.slice(0, -1).join(", ")} and ${last}`;
  return `This event contains ${list}. All of this data will be permanently deleted.`;
}

export function registrationDeletionSentence(): string {
  return "This permanently deletes the registration form and its associated registration data, including submissions and payment records.";
}
