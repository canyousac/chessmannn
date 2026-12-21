/**
 * The Active / Archived / All filter shared by the Tournaments and Events
 * surfaces (desktop and mobile).
 *
 * Archive is an organizational flag (`archived_at`), independent of the
 * lifecycle `status` and of public visibility. Rows archived by the legacy
 * behavior still carry `status = 'archived'` and are treated as archived too.
 *
 *   active   — the normal list: archived rows, and sections of archived events, excluded.
 *   archived — archived events (with their sections) and individually archived tournaments.
 *   all      — both, so a search can find everything the organizer ever made.
 */

export type ArchiveFilter = "active" | "archived" | "all";

export const ARCHIVE_FILTERS: readonly ArchiveFilter[] = ["active", "archived", "all"];

export const ARCHIVE_FILTER_LABELS: Record<ArchiveFilter, string> = {
  active: "Active",
  archived: "Archived",
  all: "All",
};

export interface ArchivableRecord {
  status?: string | null;
  archived_at?: string | null;
}

/** True when the record itself was archived (new flag or legacy status). */
export function isArchivedRecord(r: ArchivableRecord | null | undefined): boolean {
  if (!r) return false;
  return Boolean(r.archived_at) || r.status === "archived";
}

/** A tournament is hidden from the active list when it, or its parent event, is archived. */
export function isTournamentEffectivelyArchived(
  t: ArchivableRecord & { event_id?: string | null },
  parentEvent: ArchivableRecord | null | undefined,
): boolean {
  return isArchivedRecord(t) || (Boolean(t.event_id) && isArchivedRecord(parentEvent));
}

export interface ArchiveQueryArgs {
  /** Pins the server query to archived rows. */
  status?: "archived";
  /** Whether archived rows may appear at all. */
  includeArchived: boolean;
}

/** Maps the organizer's choice onto the existing server-side list arguments. */
export function archiveQueryArgs(filter: ArchiveFilter): ArchiveQueryArgs {
  if (filter === "archived") return { status: "archived", includeArchived: true };
  if (filter === "all") return { includeArchived: true };
  return { includeArchived: false };
}

/** Presentation guard: does a row with this archive state belong in the current filter? */
export function matchesArchiveFilter(archived: boolean, filter: ArchiveFilter) {
  if (filter === "archived") return archived;
  if (filter === "active") return !archived;
  return true;
}

/**
 * Events archived by the legacy behavior had their `status` overwritten with
 * 'archived'. No reliable source keeps the previous value (events have no
 * status history and the audit log never recorded event status), so it is
 * never inferred: restoring such an event requires the organizer to choose its
 * lifecycle status explicitly. See docs/legacy-archived-events.md.
 */
export const LEGACY_EVENT_RESTORE_STATUSES = ["draft", "published", "completed"] as const;
export type LegacyEventRestoreStatus = (typeof LEGACY_EVENT_RESTORE_STATUSES)[number];

export const LEGACY_STATUS_REQUIRED_MESSAGE =
  "This event was archived by an earlier version, which did not keep its previous status. Choose the status to restore it with.";

/** True when the event can only be restored with an explicit organizer choice. */
export function isLegacyArchivedEvent(r: ArchivableRecord | null | undefined): boolean {
  return r?.status === "archived";
}

/**
 * The status patch for restoring an event. Flag-archived events keep their
 * status (any chosen value is ignored); legacy rows require a choice.
 */
export function eventRestoreStatusPatch(
  current: ArchivableRecord,
  chosen: LegacyEventRestoreStatus | undefined,
): { status?: LegacyEventRestoreStatus } | { error: "legacy_status_required" } {
  if (!isLegacyArchivedEvent(current)) return {};
  if (!chosen) return { error: "legacy_status_required" };
  return { status: chosen };
}
