/**
 * Sprint 4 — OPERATION-level authorization model (pure, no I/O).
 *
 * Sprint 2/3 answered "which modules may this Arbiter open?". That is a
 * navigation question. This module answers the harder one: "may this caller
 * perform THIS operation on THIS tournament?" — evaluated server-side for
 * every mutation and every tournament read, independently of what the UI
 * rendered.
 *
 * Two rules are layered on top of `decideTournamentAccess`:
 *
 *  1. Each operation declares the module permission it belongs to, so a
 *     permission grant can never leak into a neighbouring module (a `checkin`
 *     Arbiter cannot record results).
 *  2. Each operation declares whether it mutates. Arbiters may only mutate
 *     inside operational modules (check-in, rounds, playoff, results).
 *     Structural changes — enrolling/removing players, seeding, settings,
 *     deleting a tournament — stay academy-staff-only even when the Arbiter
 *     can *see* the module. This mirrors the read-only Players module of the
 *     Arbiter workspace, but enforces it at the API instead of the UI.
 */

import {
  ACCESS_DENIED_MESSAGES,
  decideTournamentAccess,
  type AcademyRole,
  type MemberStatus,
  type OrbiterAccessRecord,
  type OrbiterPermission,
  type TournamentAccessDecision,
} from "./academy-authorization";

/** Modules where an Arbiter's permission also grants write access. */
export const ORBITER_WRITABLE_PERMISSIONS = new Set<OrbiterPermission>([
  "checkin",
  "rounds",
  "playoff",
  "results",
]);

export interface OperationSpec {
  permission: OrbiterPermission;
  /** True when the operation changes state (insert/update/delete). */
  mutation: boolean;
}

/**
 * The authoritative catalog of tournament operations. Every server function
 * that touches tournament-scoped data maps to exactly one entry, so the audit
 * of "what does this permission actually allow" is a single readable list.
 */
export const TOURNAMENT_OPERATIONS = {
  "overview.read": { permission: "overview", mutation: false },
  "overview.update": { permission: "overview", mutation: true },

  "players.read": { permission: "players", mutation: false },
  "players.enroll": { permission: "players", mutation: true },
  "players.unenroll": { permission: "players", mutation: true },
  "players.withdraw": { permission: "players", mutation: true },
  "players.seed": { permission: "players", mutation: true },

  "checkin.read": { permission: "checkin", mutation: false },
  "checkin.validate": { permission: "checkin", mutation: false },
  "checkin.mark": { permission: "checkin", mutation: true },
  "checkin.bulk": { permission: "checkin", mutation: true },
  "checkin.undo": { permission: "checkin", mutation: true },

  "rounds.read": { permission: "rounds", mutation: false },
  "rounds.generate": { permission: "rounds", mutation: true },
  "rounds.savePairings": { permission: "rounds", mutation: true },
  "rounds.publish": { permission: "rounds", mutation: true },
  "rounds.unpublish": { permission: "rounds", mutation: true },
  "rounds.start": { permission: "rounds", mutation: true },
  "rounds.delete": { permission: "rounds", mutation: true },
  "rounds.complete": { permission: "rounds", mutation: true },
  "rounds.unlock": { permission: "rounds", mutation: true },

  "standings.read": { permission: "standings", mutation: false },

  "playoff.read": { permission: "playoff", mutation: false },
  "playoff.create": { permission: "playoff", mutation: true },
  "playoff.start": { permission: "playoff", mutation: true },
  "playoff.evaluate": { permission: "playoff", mutation: true },
  "playoff.recordResult": { permission: "playoff", mutation: true },
  "playoff.clearResult": { permission: "playoff", mutation: true },
  "playoff.reset": { permission: "playoff", mutation: true },
  "playoff.update": { permission: "playoff", mutation: true },
  "playoff.delete": { permission: "playoff", mutation: true },

  "results.read": { permission: "results", mutation: false },
  "results.record": { permission: "results", mutation: true },
  "results.clear": { permission: "results", mutation: true },
} as const satisfies Record<string, OperationSpec>;

export type TournamentOperation = keyof typeof TOURNAMENT_OPERATIONS;

export function operationSpec(operation: TournamentOperation): OperationSpec {
  return TOURNAMENT_OPERATIONS[operation];
}

export interface OperationAccessDecision extends TournamentAccessDecision {
  operation: TournamentOperation;
  permission: OrbiterPermission;
  mutation: boolean;
}

/**
 * Single decision function for one operation. Mirrors the SQL surface
 * (`can_write_tournament_area`), so route guards, server functions and RLS
 * agree without a second rule set.
 */
export function decideOperationAccess(
  input: {
    role: AcademyRole | null;
    memberStatus: MemberStatus | null;
    access: OrbiterAccessRecord | null;
    operation: TournamentOperation;
  },
  now: Date = new Date(),
): OperationAccessDecision {
  const spec = operationSpec(input.operation);
  const base = decideTournamentAccess(
    {
      role: input.role,
      memberStatus: input.memberStatus,
      access: input.access,
      permission: spec.permission,
    },
    now,
  );
  const decided: OperationAccessDecision = {
    ...base,
    operation: input.operation,
    permission: spec.permission,
    mutation: spec.mutation,
  };
  if (
    base.allowed &&
    base.reason === "orbiter_permission" &&
    spec.mutation &&
    !ORBITER_WRITABLE_PERMISSIONS.has(spec.permission)
  ) {
    return { ...decided, allowed: false, reason: "missing_permission" };
  }
  return decided;
}

export function operationDeniedMessage(decision: OperationAccessDecision): string {
  return `Forbidden: ${ACCESS_DENIED_MESSAGES[decision.reason]}`;
}
