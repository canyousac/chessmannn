/**
 * Server-side gate for permanent (cascade) deletion of tournaments, events and
 * registration forms.
 *
 * Deletion is no longer refused when sign-ups or payments exist — it is gated
 * on an explicit destructive confirmation instead. The UI is never trusted for
 * this: every delete request carries the confirmation the organizer typed, and
 * the server validates it verbatim before touching a single row.
 *
 * The rule that never changes: only records scoped to the deleted
 * Event/Tournament/Registration are removed. Global players, club memberships
 * and player avatars stay — participation rows reference players with
 * `ON DELETE RESTRICT`, so the directory survives by construction.
 */
import {
  PERMANENT_DELETE_KEYWORD,
  isPermanentDeleteConfirmed,
} from "@/lib/deletion/permanent-delete";
import { serverError } from "@/lib/server-error";

export { PERMANENT_DELETE_KEYWORD, isPermanentDeleteConfirmed };

/** Rejects an unconfirmed destructive request with a 400, before any delete. */
export function assertPermanentDeleteConfirmed(confirmation: string | null | undefined): void {
  if (!isPermanentDeleteConfirmed(confirmation)) {
    throw serverError(
      `This permanent deletion was not confirmed. Type ${PERMANENT_DELETE_KEYWORD} to confirm.`,
      400,
    );
  }
}
