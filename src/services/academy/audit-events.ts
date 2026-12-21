/**
 * Sprint 5 — pure audit vocabulary + presentation.
 *
 * The audit log is written in SQL (`academy_record_audit_event`) and in server
 * functions; this module holds ONLY the shared, side-effect-free parts: the
 * action catalog, human labels, and the one-line description shown in the
 * admin view. Keeping it pure means the wording is unit-testable and identical
 * everywhere (list, filters, exports).
 */

export const AUDIT_CATEGORIES = ["access", "operation"] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

interface AuditActionMeta {
  label: string;
  category: AuditCategory;
}

/**
 * Every action the app is allowed to write. Access events describe the Arbiter
 * lifecycle (who may operate); operation events describe what an operator
 * actually did with that access.
 */
export const AUDIT_ACTIONS: Record<string, AuditActionMeta> = {
  // --- Arbiter access lifecycle (written by SQL RPCs) ---
  orbiter_invited: { label: "Arbiter invited", category: "access" },
  orbiter_invite_claimed: { label: "Arbiter invite claimed", category: "access" },
  orbiter_invite_access_updated: { label: "Invite access updated", category: "access" },
  orbiter_added: { label: "Arbiter added", category: "access" },
  orbiter_details_updated: { label: "Arbiter contact details corrected", category: "access" },
  orbiter_account_created: { label: "Arbiter account created", category: "access" },
  orbiter_credentials_reset: { label: "Arbiter credentials reset", category: "access" },
  orbiter_password_reset: { label: "Temporary password generated", category: "access" },
  orbiter_password_changed: { label: "Arbiter password changed", category: "access" },
  orbiter_reactivated: { label: "Arbiter reactivated", category: "access" },
  orbiter_removed: { label: "Arbiter removed from academy", category: "access" },
  orbiter_restored: { label: "Arbiter access restored", category: "access" },
  orbiter_deleted: { label: "Arbiter deleted permanently", category: "access" },
  orbiter_tournament_access_granted: { label: "Tournament access granted", category: "access" },
  orbiter_tournament_access_removed: { label: "Tournament access removed", category: "access" },
  orbiter_permissions_updated: { label: "Permissions changed", category: "access" },
  orbiter_expiry_changed: { label: "Expiry changed", category: "access" },
  orbiter_access_revoked: { label: "Access revoked", category: "access" },
  orbiter_access_restored: { label: "Access restored", category: "access" },
  // --- Operational actions (written by server functions) ---
  checkin_marked: { label: "Player checked in", category: "operation" },
  checkin_bulk: { label: "Bulk check-in", category: "operation" },
  checkin_undone: { label: "Check-in undone", category: "operation" },
  round_generated: { label: "Round generated", category: "operation" },
  round_published: { label: "Round published", category: "operation" },
  result_recorded: { label: "Result recorded", category: "operation" },
  result_updated: { label: "Result updated", category: "operation" },
};

export type AuditAction = keyof typeof AUDIT_ACTIONS;

export function auditActionLabel(action: string): string {
  return AUDIT_ACTIONS[action]?.label ?? humanizeAction(action);
}

export function auditActionCategory(action: string): AuditCategory | null {
  return AUDIT_ACTIONS[action]?.category ?? null;
}

/** Fallback for an action written by a newer migration than this bundle. */
export function humanizeAction(action: string): string {
  const words = action.replace(/_/g, " ").trim();
  if (!words) return "Unknown action";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type AuditJsonValue =
  string | number | boolean | null | AuditJsonValue[] | { [key: string]: AuditJsonValue };

/** JSON-only shape so audit events stay serializable across the RPC boundary. */
export type AuditMetadata = { [key: string]: AuditJsonValue };

export interface AcademyAuditEvent {
  id: string;
  createdAt: string;
  action: string;
  actorUserId: string | null;
  actorRole: string | null;
  actorName: string | null;
  actorEmail: string | null;
  targetUserId: string | null;
  targetName: string | null;
  targetEmail: string | null;
  targetTournamentId: string | null;
  tournamentName: string | null;
  metadata: AuditMetadata;
}

export function actorLabel(event: AcademyAuditEvent): string {
  return event.actorName ?? event.actorEmail ?? "Unknown actor";
}

export function targetLabel(event: AcademyAuditEvent): string | null {
  const metaEmail = typeof event.metadata.email === "string" ? event.metadata.email : null;
  return event.targetName ?? event.targetEmail ?? metaEmail;
}

function asStringArray(value: AuditJsonValue | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function section(metadata: AuditMetadata, key: "before" | "after"): AuditMetadata {
  const value = metadata[key];
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function formatExpiry(value: AuditJsonValue | undefined): string {
  if (typeof value !== "string" || value === "") return "no expiry";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "no expiry";
  return parsed.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * A single sentence explaining what changed. Never renders raw ids and never
 * echoes anything but the safe fields the writers put in `metadata`.
 */
export function describeAuditEvent(event: AcademyAuditEvent): string {
  const metadata = event.metadata ?? {};
  const before = section(metadata, "before");
  const after = section(metadata, "after");

  switch (event.action) {
    case "orbiter_permissions_updated": {
      const granted = asStringArray(metadata.granted);
      const removed = asStringArray(metadata.removed);
      const parts: string[] = [];
      if (granted.length > 0) parts.push(`granted ${granted.join(", ")}`);
      if (removed.length > 0) parts.push(`removed ${removed.join(", ")}`);
      if (parts.length === 0) {
        const permissions = asStringArray(after.permissions);
        return permissions.length > 0 ? `Permissions: ${permissions.join(", ")}` : "No change";
      }
      return capitalize(parts.join("; "));
    }
    case "orbiter_expiry_changed":
      return `Expiry ${formatExpiry(before.expires_at)} → ${formatExpiry(after.expires_at)}`;
    case "orbiter_access_revoked":
      return "Access set to revoked; assignment kept for history";
    case "orbiter_access_restored":
      return `Access reactivated until ${formatExpiry(after.expires_at)}`;
    case "orbiter_tournament_access_granted":
      return `Granted ${asStringArray(after.permissions).join(", ") || "no permissions"}, until ${formatExpiry(after.expires_at)}`;
    case "orbiter_tournament_access_removed":
      return "Tournament removed from this Arbiter's assignments";
    case "orbiter_invited":
      return `Invite pending for ${typeof metadata.email === "string" ? metadata.email : "operator"}`;
    case "orbiter_deleted":
      return `Account and academy access permanently deleted${typeof metadata.target_email === "string" ? ` (${metadata.target_email})` : ""}`;
    case "orbiter_invite_claimed":
      return "Signed up and activated their pending Arbiter access";
    case "checkin_bulk":
      return `${countOf(metadata, "checked_in")} checked in, ${countOf(metadata, "failed")} skipped`;
    case "checkin_marked":
    case "checkin_undone":
      return typeof metadata.player === "string" ? metadata.player : "Attendance updated";
    case "round_generated":
      return `Round ${countOf(metadata, "round_number")} with ${countOf(metadata, "pairings")} pairings`;
    case "round_published":
      return `Round ${countOf(metadata, "round_number")} published`;
    case "result_recorded":
    case "result_updated":
      return typeof metadata.result === "string" ? `Result ${metadata.result}` : "Result changed";
    default:
      return "—";
  }
}

function countOf(metadata: AuditMetadata, key: string): string {
  const value = metadata[key];
  return typeof value === "number" ? String(value) : "?";
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export interface AuditFilters {
  action?: string | null;
  actorUserId?: string | null;
  tournamentId?: string | null;
  category?: AuditCategory | null;
}

/** Client-side refinement of an already academy-scoped page of events. */
export function filterAuditEvents(
  events: AcademyAuditEvent[],
  filters: AuditFilters,
): AcademyAuditEvent[] {
  return events.filter((event) => {
    if (filters.action && event.action !== filters.action) return false;
    if (filters.actorUserId && event.actorUserId !== filters.actorUserId) return false;
    if (filters.tournamentId && event.targetTournamentId !== filters.tournamentId) return false;
    if (filters.category && auditActionCategory(event.action) !== filters.category) return false;
    return true;
  });
}
