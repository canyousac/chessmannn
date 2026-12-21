/**
 * Sprint 7 — pure model for the Admin row action menu on Staff & Arbiters.
 *
 * No I/O: which actions an admin may see for a row is decided here and enforced
 * again server-side (academy_orbiter_reset_target / academy_set_orbiter_membership).
 */
import { isAcademyAdmin, type AcademyRole, type MemberStatus } from "./academy-authorization";

export const ORBITER_ROW_ACTIONS = [
  "manage_access",
  "reset_password",
  "remove",
  "restore",
  "delete_permanently",
] as const;
export type OrbiterRowAction = (typeof ORBITER_ROW_ACTIONS)[number];

export const ORBITER_ROW_ACTION_LABELS: Record<OrbiterRowAction, string> = {
  manage_access: "Manage access",
  reset_password: "Generate temporary password",
  remove: "Remove Arbiter",
  restore: "Restore access",
  delete_permanently: "Delete Arbiter permanently",
};

export interface OrbiterRowSubject {
  role: AcademyRole;
  /** Academy membership status; a removed orbiter is `suspended`. */
  memberStatus: MemberStatus;
  /** Legacy pending invite rows have no auth account yet. */
  pending?: boolean;
}

/**
 * Owners, admins and members are not Arbiters and get no menu at all.
 * A removed (suspended) Arbiter cannot receive a temporary password — access is
 * restored first, then the credential can be reset.
 * Legacy pending invites have no auth user, so only access management applies.
 */
export function orbiterRowActions(subject: OrbiterRowSubject): OrbiterRowAction[] {
  if (subject.role !== "orbiter" || isAcademyAdmin(subject.role)) return [];
  if (subject.pending) return ["manage_access"];
  if (subject.memberStatus !== "active") return ["manage_access", "restore", "delete_permanently"];
  return ["manage_access", "reset_password", "remove", "delete_permanently"];
}

export function canResetOrbiterPassword(subject: OrbiterRowSubject): boolean {
  return orbiterRowActions(subject).includes("reset_password");
}

export function canDeleteOrbiterPermanently(subject: OrbiterRowSubject): boolean {
  return orbiterRowActions(subject).includes("delete_permanently");
}

/** The delete dialog only arms when the admin types this exact word. */
export const DELETE_CONFIRMATION_WORD = "DELETE";

export function isDeleteConfirmed(input: string): boolean {
  return input.trim() === DELETE_CONFIRMATION_WORD;
}

export function canRemoveOrbiter(subject: OrbiterRowSubject): boolean {
  return orbiterRowActions(subject).includes("remove");
}

/**
 * Guard for the one-time reset result. A failed server function can reach the
 * client as an opaque object, which must never open an empty credentials panel.
 */
export interface PasswordResetResult {
  email: string;
  temporaryPassword: string;
  userId: string;
}

export function isUsablePasswordResetResult(value: unknown): value is PasswordResetResult {
  if (value === null || typeof value !== "object" || value instanceof Response) return false;
  const candidate = value as Partial<PasswordResetResult>;
  return (
    typeof candidate.email === "string" &&
    candidate.email.trim() !== "" &&
    typeof candidate.userId === "string" &&
    candidate.userId.trim() !== "" &&
    typeof candidate.temporaryPassword === "string" &&
    candidate.temporaryPassword.length >= 8
  );
}
