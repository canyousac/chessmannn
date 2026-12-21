/**
 * Pure academy authorization model. No I/O, no Supabase — safe to import from
 * both client and server code, and unit-testable.
 *
 * Model: User -> Academy membership -> Role -> Tournament assignment -> Permissions
 */

export type AcademyRole = "owner" | "admin" | "member" | "orbiter";
export type MemberStatus = "active" | "suspended";
export type OrbiterAccessStatus = "active" | "expired" | "revoked";

export const ORBITER_PERMISSIONS = [
  "overview",
  "players",
  "checkin",
  "rounds",
  "standings",
  "playoff",
  "results",
] as const;

export type OrbiterPermission = (typeof ORBITER_PERMISSIONS)[number];

export const ORBITER_PERMISSION_LABELS: Record<OrbiterPermission, string> = {
  overview: "Overview",
  players: "Players",
  checkin: "Check-in",
  rounds: "Rounds",
  standings: "Standings",
  playoff: "Playoff / Final",
  results: "Results",
};

/** Academy-level roles surfaced in this phase. Kept deliberately small. */
export const ACADEMY_ROLE_LABELS: Record<AcademyRole, string> = {
  owner: "Admin (owner)",
  admin: "Admin",
  member: "Member",
  orbiter: "Arbiter",
};

/** Full academy access: the registering user (owner) and promoted admins. */
export function isAcademyAdmin(role: AcademyRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

export function isOrbiter(role: AcademyRole | null | undefined): boolean {
  return role === "orbiter";
}

export interface OrbiterAccessRecord {
  status: OrbiterAccessStatus;
  expiresAt: string | null;
  permissions: OrbiterPermission[];
}

/**
 * Stored status plus wall-clock expiry. Expired/revoked records are retained
 * for history; they simply stop granting access.
 */
export function effectiveOrbiterStatus(
  access: Pick<OrbiterAccessRecord, "status" | "expiresAt">,
  now: Date = new Date(),
): OrbiterAccessStatus {
  if (access.status === "revoked") return "revoked";
  if (access.status === "expired") return "expired";
  if (access.expiresAt && new Date(access.expiresAt).getTime() <= now.getTime()) return "expired";
  return "active";
}

export function isOrbiterAccessLive(
  access: Pick<OrbiterAccessRecord, "status" | "expiresAt">,
  now: Date = new Date(),
): boolean {
  return effectiveOrbiterStatus(access, now) === "active";
}

export function orbiterCan(
  access: OrbiterAccessRecord | null | undefined,
  permission: OrbiterPermission,
  now: Date = new Date(),
): boolean {
  if (!access) return false;
  if (!isOrbiterAccessLive(access, now)) return false;
  return access.permissions.includes(permission);
}

export interface TournamentAccessDecision {
  allowed: boolean;
  reason:
    | "academy_staff"
    | "orbiter_permission"
    | "not_a_member"
    | "membership_suspended"
    | "no_assignment"
    | "assignment_expired"
    | "assignment_revoked"
    | "missing_permission";
}

/**
 * Single reusable decision function mirrored by the SQL helpers
 * (`orbiter_has_permission`, `can_write_tournament`). Server functions call
 * this so route/API/data-access checks share one rule set.
 */
export function decideTournamentAccess(
  input: {
    role: AcademyRole | null;
    memberStatus: MemberStatus | null;
    access: OrbiterAccessRecord | null;
    permission: OrbiterPermission;
  },
  now: Date = new Date(),
): TournamentAccessDecision {
  const { role, memberStatus, access, permission } = input;
  if (role === null) return { allowed: false, reason: "not_a_member" };
  if (memberStatus === "suspended") return { allowed: false, reason: "membership_suspended" };
  if (role === "owner" || role === "admin" || role === "member") {
    return { allowed: true, reason: "academy_staff" };
  }
  if (!access) return { allowed: false, reason: "no_assignment" };
  const status = effectiveOrbiterStatus(access, now);
  if (status === "revoked") return { allowed: false, reason: "assignment_revoked" };
  if (status === "expired") return { allowed: false, reason: "assignment_expired" };
  if (!access.permissions.includes(permission)) {
    return { allowed: false, reason: "missing_permission" };
  }
  return { allowed: true, reason: "orbiter_permission" };
}

export const ACCESS_DENIED_MESSAGES: Record<TournamentAccessDecision["reason"], string> = {
  academy_staff: "Allowed.",
  orbiter_permission: "Allowed.",
  not_a_member: "You do not belong to this academy.",
  membership_suspended: "Your academy access is suspended.",
  no_assignment: "You are not assigned to this tournament.",
  assignment_expired: "Your access to this tournament has expired.",
  assignment_revoked: "Your access to this tournament has been revoked.",
  missing_permission: "You do not have permission for this tournament function.",
};

/**
 * Navigation scope for the workspace shell. Until the organization (and so
 * the role) has resolved, render the minimal Arbiter navigation so items the
 * user may not have never flash. Presentation only — servers re-check access.
 */
export function minimalWorkspaceNav(
  org: { role?: AcademyRole | null } | null | undefined,
): boolean {
  return !org || isOrbiter(org.role);
}

/** Staff roles that mean the user has their own (home) academy. */
export type HomeAcademyRole = Exclude<AcademyRole, "orbiter">;

/**
 * Early home-academy membership, read from the user's own membership rows
 * before the full organization bootstrap finishes. Arbiter seats in another
 * academy never count. `undefined` = still unresolved (or lookup failed).
 */
export function homeAcademyRoleFromMemberships(
  rows: ReadonlyArray<{ role: string | null }> | null | undefined,
): HomeAcademyRole | null {
  if (!rows) return null;
  for (const row of rows) {
    if (row.role === "owner" || row.role === "admin" || row.role === "member") return row.role;
  }
  return null;
}

/**
 * Role the sidebar should render with. The bootstrapped organization wins;
 * until then a confirmed home-academy role renders the full menu at once,
 * otherwise the minimal menu stays (Arbiter-only or genuinely unresolved).
 */
export function initialNavRole(
  org: { role?: AcademyRole | null } | null | undefined,
  earlyHomeRole: HomeAcademyRole | null | undefined,
): AcademyRole | null {
  if (org) return org.role ?? null;
  return earlyHomeRole ?? null;
}
