// Phase 2.2 — the registration status state machine (ADR-0027 §6).
//
// Pure: no database code. Every status change in later phases must ask this
// module first, so notifications and audit have one place to hook.

import type { RegistrationStatus } from "@/services/registration/registration.types";

export type { RegistrationStatus };

export const REGISTRATION_STATUSES: readonly RegistrationStatus[] = Object.freeze([
  "pending",
  "payment_pending",
  "approved",
  "checked_in",
  "waitlisted",
  "rejected",
  "withdrawn",
  "cancelled",
]);

/** Statuses from which no further transition is legal. */
export const TERMINAL_STATUSES: readonly RegistrationStatus[] = Object.freeze([
  "withdrawn",
  "cancelled",
]);

/** Why a transition exists, for the audit trail and organizer UI copy. */
export type TransitionReasonCode =
  | "approve"
  | "await_payment"
  | "payment_captured"
  | "waitlist"
  | "promote"
  | "reject"
  | "reopen"
  | "check_in"
  | "undo_check_in"
  | "withdraw"
  | "cancel";

export interface StatusTransition {
  from: RegistrationStatus;
  to: RegistrationStatus;
  reason: TransitionReasonCode;
  description: string;
  /** Reserved transitions belong to a later phase but are already legal here. */
  phase: "phase_2" | "reserved";
}

const TRANSITIONS: readonly StatusTransition[] = Object.freeze([
  {
    from: "pending",
    to: "approved",
    reason: "approve",
    description: "Organizer approved the entry",
    phase: "phase_2",
  },
  {
    from: "pending",
    to: "waitlisted",
    reason: "waitlist",
    description: "Capacity full; moved to the waiting list",
    phase: "phase_2",
  },
  {
    from: "pending",
    to: "rejected",
    reason: "reject",
    description: "Organizer rejected the entry",
    phase: "phase_2",
  },
  {
    from: "pending",
    to: "payment_pending",
    reason: "await_payment",
    description: "Awaiting payment",
    phase: "reserved",
  },
  {
    from: "pending",
    to: "withdrawn",
    reason: "withdraw",
    description: "Registrant withdrew",
    phase: "phase_2",
  },
  {
    from: "pending",
    to: "cancelled",
    reason: "cancel",
    description: "Organizer cancelled the entry",
    phase: "phase_2",
  },

  {
    from: "payment_pending",
    to: "approved",
    reason: "payment_captured",
    description: "Payment captured; entry approved",
    phase: "reserved",
  },
  {
    from: "payment_pending",
    to: "pending",
    reason: "reopen",
    description: "Payment requirement removed",
    phase: "reserved",
  },
  {
    from: "payment_pending",
    to: "waitlisted",
    reason: "waitlist",
    description: "Capacity full; moved to the waiting list",
    phase: "reserved",
  },
  {
    from: "payment_pending",
    to: "rejected",
    reason: "reject",
    description: "Organizer rejected the entry",
    phase: "reserved",
  },
  {
    from: "payment_pending",
    to: "withdrawn",
    reason: "withdraw",
    description: "Registrant withdrew",
    phase: "reserved",
  },
  {
    from: "payment_pending",
    to: "cancelled",
    reason: "cancel",
    description: "Organizer cancelled the entry",
    phase: "reserved",
  },

  {
    from: "waitlisted",
    to: "approved",
    reason: "promote",
    description: "Promoted from the waiting list",
    phase: "phase_2",
  },
  {
    from: "waitlisted",
    to: "pending",
    reason: "reopen",
    description: "Returned to review",
    phase: "phase_2",
  },
  {
    from: "waitlisted",
    to: "rejected",
    reason: "reject",
    description: "Organizer rejected the entry",
    phase: "phase_2",
  },
  {
    from: "waitlisted",
    to: "withdrawn",
    reason: "withdraw",
    description: "Registrant withdrew",
    phase: "phase_2",
  },
  {
    from: "waitlisted",
    to: "cancelled",
    reason: "cancel",
    description: "Organizer cancelled the entry",
    phase: "phase_2",
  },

  {
    from: "approved",
    to: "checked_in",
    reason: "check_in",
    description: "Checked in on site",
    phase: "reserved",
  },
  {
    from: "approved",
    to: "waitlisted",
    reason: "waitlist",
    description: "Returned to the waiting list",
    phase: "phase_2",
  },
  {
    from: "approved",
    to: "withdrawn",
    reason: "withdraw",
    description: "Registrant withdrew",
    phase: "phase_2",
  },
  {
    from: "approved",
    to: "cancelled",
    reason: "cancel",
    description: "Organizer cancelled the entry",
    phase: "phase_2",
  },

  {
    from: "checked_in",
    to: "approved",
    reason: "undo_check_in",
    description: "Check-in reverted",
    phase: "reserved",
  },
  {
    from: "checked_in",
    to: "withdrawn",
    reason: "withdraw",
    description: "Registrant withdrew",
    phase: "reserved",
  },
  {
    from: "checked_in",
    to: "cancelled",
    reason: "cancel",
    description: "Organizer cancelled the entry",
    phase: "reserved",
  },

  {
    from: "rejected",
    to: "pending",
    reason: "reopen",
    description: "Reopened for review",
    phase: "phase_2",
  },
  {
    from: "rejected",
    to: "cancelled",
    reason: "cancel",
    description: "Organizer cancelled the entry",
    phase: "phase_2",
  },
]);

const BY_FROM = new Map<RegistrationStatus, readonly StatusTransition[]>();
for (const status of REGISTRATION_STATUSES) {
  BY_FROM.set(
    status,
    Object.freeze(TRANSITIONS.filter((transition) => transition.from === status)),
  );
}

export const ALL_TRANSITIONS = TRANSITIONS;

export function isRegistrationStatus(value: unknown): value is RegistrationStatus {
  return typeof value === "string" && (REGISTRATION_STATUSES as readonly string[]).includes(value);
}

export function isTerminalStatus(status: RegistrationStatus): boolean {
  return (TERMINAL_STATUSES as readonly string[]).includes(status);
}

/** Transitions legal from `status`, in declaration order. */
export function allowedTransitions(status: RegistrationStatus): readonly StatusTransition[] {
  return BY_FROM.get(status) ?? Object.freeze([]);
}

/** Target statuses legal from `status`. */
export function allowedTargets(status: RegistrationStatus): readonly RegistrationStatus[] {
  return Object.freeze(allowedTransitions(status).map((transition) => transition.to));
}

/** Target statuses that are *not* legal from `status`. */
export function illegalTargets(status: RegistrationStatus): readonly RegistrationStatus[] {
  const allowed = new Set(allowedTargets(status));
  return Object.freeze(REGISTRATION_STATUSES.filter((candidate) => !allowed.has(candidate)));
}

export type StatusTransitionResult =
  | { allowed: true; transition: StatusTransition; reason: TransitionReasonCode; message: string }
  | { allowed: false; transition: null; reason: null; message: string };

/** The single decision point for a status change. */
export function evaluateTransition(from: unknown, to: unknown): StatusTransitionResult {
  if (!isRegistrationStatus(from)) {
    return {
      allowed: false,
      transition: null,
      reason: null,
      message: `Unknown source status "${String(from)}"`,
    };
  }
  if (!isRegistrationStatus(to)) {
    return {
      allowed: false,
      transition: null,
      reason: null,
      message: `Unknown target status "${String(to)}"`,
    };
  }
  if (from === to) {
    return {
      allowed: false,
      transition: null,
      reason: null,
      message: `Registration is already ${from}`,
    };
  }
  if (isTerminalStatus(from)) {
    return {
      allowed: false,
      transition: null,
      reason: null,
      message: `${from} is a terminal status`,
    };
  }
  const transition = allowedTransitions(from).find((candidate) => candidate.to === to);
  if (!transition) {
    return {
      allowed: false,
      transition: null,
      reason: null,
      message: `Cannot move a registration from ${from} to ${to}`,
    };
  }
  return { allowed: true, transition, reason: transition.reason, message: transition.description };
}

export function canTransition(from: unknown, to: unknown): boolean {
  return evaluateTransition(from, to).allowed;
}

/** Throws on an illegal transition; returns the transition otherwise. */
export function assertTransition(
  from: RegistrationStatus,
  to: RegistrationStatus,
): StatusTransition {
  const result = evaluateTransition(from, to);
  if (!result.allowed) throw new Error(result.message);
  return result.transition;
}

/** Transitions reachable for a given reason code, e.g. bulk "approve". */
export function transitionsForReason(reason: TransitionReasonCode): readonly StatusTransition[] {
  return Object.freeze(TRANSITIONS.filter((transition) => transition.reason === reason));
}
