// Pure mirror of db/migrations/20260886000000_event_entry_sync_on_approval.sql.
// When an event-level parent registration transitions into "approved", its
// tournament entries in pending/payment_pending are approved too. Payments are
// never touched: the parent stays the payment owner.

export type SyncRegistrationStatus =
  | "pending"
  | "payment_pending"
  | "waitlisted"
  | "approved"
  | "checked_in"
  | "rejected"
  | "withdrawn"
  | "cancelled";

export interface SyncRegistration {
  id: string;
  status: SyncRegistrationStatus;
  tournamentId: string | null;
  parentRegistrationId: string | null;
  deletedAt: string | null;
}

export const SYNCABLE_ENTRY_STATUSES: readonly SyncRegistrationStatus[] = [
  "pending",
  "payment_pending",
];

/** Ids of child entries to approve for a parent status transition. */
export function planEntrySync(
  previousStatus: SyncRegistrationStatus,
  parent: SyncRegistration,
  entries: readonly SyncRegistration[],
): string[] {
  if (parent.status !== "approved" || previousStatus === "approved") return [];
  if (parent.parentRegistrationId !== null || parent.tournamentId !== null) return [];
  if (parent.deletedAt !== null) return [];
  return entries
    .filter(
      (e) =>
        e.parentRegistrationId === parent.id &&
        e.deletedAt === null &&
        SYNCABLE_ENTRY_STATUSES.includes(e.status),
    )
    .map((e) => e.id);
}
