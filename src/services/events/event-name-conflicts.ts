/**
 * Pure helpers for the event-creation uniqueness rules.
 *
 * Two independent database guarantees exist on `public.events`
 * (db/migrations/20260729001500_events.sql):
 *
 *  1. `events_org_name_unique` — one event name per organization,
 *     case-insensitive. A genuine business rule, kept as-is.
 *  2. `events_slug_key` — the slug is unique **globally**, because it is the
 *     public URL of the event. Rows in other organizations are invisible under
 *     RLS, so a pre-insert availability probe can never see all of them; a
 *     collision must therefore be retried with a fresh suffix instead of being
 *     reported as "this already exists" (the tournament create path already
 *     works this way).
 *
 * Tournament names live in a different table and never take part in these
 * checks. Nothing here is a soft-delete or a second "deleted" state: once the
 * row is gone, no name or slug is held.
 */

export type EventInsertConflict = "name" | "slug" | null;

interface PostgresErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

function conflictText(error: PostgresErrorLike | null | undefined): string {
  if (!error) return "";
  return [error.message, error.details, error.hint]
    .filter((v): v is string => typeof v === "string")
    .join(" | ")
    .toLowerCase();
}

/** Which unique index a failed event insert hit, if any. */
export function classifyEventInsertConflict(
  error: PostgresErrorLike | null | undefined,
): EventInsertConflict {
  if (!error) return null;
  const text = conflictText(error);
  const isUnique =
    error.code === "23505" || /duplicate key|unique constraint|already exists/.test(text);
  if (!isUnique) return null;
  if (/events_org_name_unique|\(name\)|lower\(name\)/.test(text)) return "name";
  if (/events_slug_key|\(slug\)/.test(text)) return "slug";
  // Unlabelled unique violation on an event insert: treat as a slug collision,
  // which is the one the application can resolve on its own.
  return "slug";
}

/** `festival`, `festival-2`, `festival-ab12`, … — deterministic for attempt 1. */
export function nextEventSlugCandidate(base: string, attempt: number, salt?: string): string {
  const stem = base || "event";
  if (attempt <= 0) return stem;
  if (attempt === 1) return `${stem}-2`;
  return `${stem}-${salt ?? Math.random().toString(36).slice(2, 6)}`;
}

export interface ConflictingEvent {
  name: string;
  status: string;
}

/**
 * The message an organizer sees when the event name really is taken inside
 * their own organization. An archived event still holds its name, and archived
 * events are hidden from the events list, so the message has to say so —
 * otherwise the name looks free while the database disagrees.
 */
export function eventNameConflictMessage(
  requestedName: string,
  conflicting: ConflictingEvent | null,
): string {
  const name = conflicting?.name?.trim() || requestedName.trim();
  if (conflicting?.status === "archived") {
    return `An archived event named "${name}" already uses this name. Restore or rename that event, or choose a different name.`;
  }
  return `An event named "${name}" already exists. Please choose a different name.`;
}

/** Message for a delete that reported success but removed nothing. */
export const EVENT_DELETE_NOT_APPLIED =
  "This event could not be deleted. It may already have been removed, or you may not have permission to delete it.";

export const EVENT_SECTIONS_NOT_DELETED =
  "This event still has tournaments that could not be deleted, so the event was kept. Please try again.";
