// Phase 4 — Registration Confirmation (ADR-0031).
//
// The orchestration layer. Pure: no React, no Supabase, no fetching.
//
// This module owns NOTHING. It reads facts the owning modules already publish
// — registration status (registration owns it), payment status (payment owns
// it), form settings and capacity — and derives, on every read:
//
//   * a confirmation state
//   * the blockers standing in the way, each attributed to its owning module
//   * the single next action, and who must take it
//   * a readiness score for dashboards, notifications and the player portal
//
// Nothing here is persisted. Confirmation is executed by asking the
// registration machine for the `payment_pending -> approved` transition it
// already declares; this module never mutates anything and never relaxes
// another module's rule.

import { isTerminalPaymentStatus } from "@/lib/payment/status";
import type { PaymentMethod, PaymentStatus } from "@/lib/payment/types";
import type { RegistrationApprovalMode } from "@/services/registration/registration.types";

import type { CapacityResult } from "./capacity";
import { evaluateTransition, isTerminalStatus, type RegistrationStatus } from "./status";

// ---------------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------------

/**
 * `not_applicable` — the form never required payment-gated confirmation.
 * `awaiting_payment` — no payment fact yet, or proof still missing.
 * `awaiting_verification` — proof is in, a human decision is outstanding.
 * `ready` — payment verified and the registration transition is legal now.
 * `confirmed` — already approved (or beyond); nothing left to orchestrate.
 * `blocked` — something the owning module must clear first.
 */
export type ConfirmationState =
  | "not_applicable"
  | "awaiting_payment"
  | "awaiting_verification"
  | "ready"
  | "confirmed"
  | "blocked";

/** Which module is authoritative for clearing a blocker. */
export type ConfirmationOwner = "registration" | "payment" | "capacity" | "organizer";

export type ConfirmationBlockerCode =
  | "registration_terminal"
  | "registration_rejected"
  | "transition_illegal"
  | "payment_missing"
  | "payment_unverified"
  | "payment_rejected"
  | "capacity_full"
  | "duplicate_unresolved";

export interface ConfirmationBlocker {
  code: ConfirmationBlockerCode;
  owner: ConfirmationOwner;
  message: string;
}

export type ConfirmationActionCode =
  | "none"
  | "await_payment_submission"
  | "await_payment_proof"
  | "verify_payment"
  | "resolve_payment_rejection"
  | "resolve_duplicate"
  | "free_capacity"
  | "confirm_registration"
  | "reopen_registration";

export interface ConfirmationNextAction {
  code: ConfirmationActionCode;
  /** Short imperative label; safe for buttons, dashboards and notifications. */
  label: string;
  /** Longer sentence for panels and emails. */
  description: string;
  /** Who has to act. `organizer` means a Confirm click in this app. */
  owner: ConfirmationOwner;
  /** True when an organizer can act on it right now, in this app. */
  actionable: boolean;
}

export interface ConfirmationResult {
  state: ConfirmationState;
  /** True only when an organizer may press Confirm right now. */
  canConfirm: boolean;
  blockers: readonly ConfirmationBlocker[];
  /**
   * The transition Confirm would ask the registration machine to perform, or
   * `null`. Confirmation never performs it itself.
   */
  proposedTransition: { from: RegistrationStatus; to: RegistrationStatus } | null;
  /** Derived, never persisted. Reused by dashboards and notifications. */
  nextAction: ConfirmationNextAction;
  /** Derived, never persisted. 0–100, monotonic along the happy path. */
  readinessScore: number;
  /** Whether this registration is on the payment-gated confirmation path. */
  paymentRequired: boolean;
}

export interface ConfirmationRegistrationFacts {
  status: RegistrationStatus;
  /** Present once confirmation has generated it. Never generated here. */
  registrationNumber?: string | null;
  /** A duplicate report exists and has not been resolved. */
  duplicateUnresolved?: boolean;
}

export interface ConfirmationPaymentFacts {
  status: PaymentStatus;
  /** A payment record with no screenshot is still awaiting proof. */
  hasProof?: boolean;
  /**
   * Phase 6.3 P1 #1 — the method the payment actually uses. Only affects the
   * participant-facing wording of the next action; no state, score, blocker or
   * transition depends on it.
   */
  method?: PaymentMethod | null;
}

export interface ConfirmationInput {
  registration: ConfirmationRegistrationFacts;
  /** `null` when no payment fact has been recorded for this registration. */
  payment?: ConfirmationPaymentFacts | null;
  form: { approvalMode: RegistrationApprovalMode };
  /**
   * Authoritative fee fact: the entry has a price, so a payment is owed even
   * when no payment row exists yet (the registrant skipped the payment step).
   * Optional — omitted callers keep the previous derivation exactly.
   */
  feeRequired?: boolean;
  /** Already-resolved capacity for the form. Optional; unlimited when absent. */
  capacity?: CapacityResult | null;
}

// ---------------------------------------------------------------------------
// Readiness scoring
// ---------------------------------------------------------------------------

/**
 * Weighted milestones. Two ladders, because a form that never asked for money
 * has fewer milestones to clear. Both sum to 100, so a score is comparable
 * across forms.
 */
export const READINESS_WEIGHTS_PAID = Object.freeze({
  intake: 20,
  paymentRecorded: 15,
  proofAttached: 15,
  paymentVerified: 25,
  unblocked: 15,
  confirmed: 10,
});

export const READINESS_WEIGHTS_FREE = Object.freeze({
  intake: 40,
  unblocked: 30,
  confirmed: 30,
});

/** Statuses at or beyond confirmation. */
const CONFIRMED_STATUSES: readonly RegistrationStatus[] = Object.freeze(["approved", "checked_in"]);

function isConfirmed(status: RegistrationStatus): boolean {
  return (CONFIRMED_STATUSES as readonly string[]).includes(status);
}

function scoreReadiness(input: {
  paymentRequired: boolean;
  intakeLive: boolean;
  paymentRecorded: boolean;
  proofAttached: boolean;
  paymentVerified: boolean;
  unblocked: boolean;
  confirmed: boolean;
}): number {
  if (!input.paymentRequired) {
    const w = READINESS_WEIGHTS_FREE;
    return (
      (input.intakeLive ? w.intake : 0) +
      (input.unblocked ? w.unblocked : 0) +
      (input.confirmed ? w.confirmed : 0)
    );
  }
  const w = READINESS_WEIGHTS_PAID;
  return (
    (input.intakeLive ? w.intake : 0) +
    (input.paymentRecorded ? w.paymentRecorded : 0) +
    (input.proofAttached ? w.proofAttached : 0) +
    (input.paymentVerified ? w.paymentVerified : 0) +
    (input.unblocked ? w.unblocked : 0) +
    (input.confirmed ? w.confirmed : 0)
  );
}

// ---------------------------------------------------------------------------
// Next action
// ---------------------------------------------------------------------------

const ACTIONS: Readonly<Record<ConfirmationActionCode, Omit<ConfirmationNextAction, "code">>> =
  Object.freeze({
    none: {
      label: "No action needed",
      description: "This registration needs nothing from the confirmation workflow.",
      owner: "registration",
      actionable: false,
    },
    await_payment_submission: {
      label: "Waiting for payment",
      description: "The registrant has not recorded a payment yet.",
      owner: "payment",
      actionable: false,
    },
    await_payment_proof: {
      label: "Waiting for proof",
      description: "A payment was started but no screenshot has been uploaded yet.",
      owner: "payment",
      actionable: false,
    },
    verify_payment: {
      label: "Verify payment",
      description: "Proof is waiting in the payment inbox for an organizer decision.",
      owner: "payment",
      actionable: true,
    },
    resolve_payment_rejection: {
      label: "Resolve rejected payment",
      description:
        "The payment was rejected. Ask the registrant for a new screenshot, or reject the entry.",
      owner: "payment",
      actionable: true,
    },
    resolve_duplicate: {
      label: "Resolve duplicate",
      description: "A possible duplicate must be resolved before this entry can be confirmed.",
      owner: "registration",
      actionable: true,
    },
    free_capacity: {
      label: "Free a seat",
      description: "The tournament is full, so confirming would oversell it.",
      owner: "capacity",
      actionable: false,
    },
    confirm_registration: {
      label: "Confirm registration",
      description:
        "Payment is verified. Confirming generates the registration number, creates the player and enrols them.",
      owner: "organizer",
      actionable: true,
    },
    reopen_registration: {
      label: "Reopen registration",
      description: "This entry is closed; reopen it before it can be confirmed.",
      owner: "registration",
      actionable: true,
    },
  });

function action(code: ConfirmationActionCode): ConfirmationNextAction {
  return { code, ...ACTIONS[code] };
}

/**
 * Phase 6.3 P1 #1 — a hosted-gateway payer never uploads a screenshot, so the
 * manual "waiting for proof" copy is replaced with provider-confirmation copy.
 * Same action code, same owner, same actionability: wording only.
 */
const GATEWAY_AWAIT_ACTION: Omit<ConfirmationNextAction, "code"> = Object.freeze({
  label: "Awaiting payment confirmation",
  description: "Waiting for the payment provider to confirm your payment.",
  owner: "payment",
  actionable: false,
});

function awaitPaymentAction(
  code: Extract<ConfirmationActionCode, "await_payment_proof" | "await_payment_submission">,
  method: PaymentMethod | null | undefined,
): ConfirmationNextAction {
  if (method === "gateway") return { code, ...GATEWAY_AWAIT_ACTION };
  return action(code);
}

// ---------------------------------------------------------------------------
// The verdict
// ---------------------------------------------------------------------------

/**
 * Derives the confirmation verdict. Pure and total: every input combination
 * yields a state, a next action and a score.
 */
export function resolveConfirmation(input: ConfirmationInput): ConfirmationResult {
  const status = input.registration.status;
  const payment = input.payment ?? null;
  const paymentMethod: PaymentMethod | null = payment?.method ?? null;
  const paymentRequired =
    input.feeRequired === true || input.form.approvalMode === "on_payment" || payment !== null;

  const blockers: ConfirmationBlocker[] = [];

  const confirmed = isConfirmed(status);
  const intakeLive = !isTerminalStatus(status) && status !== "rejected";
  const paymentRecorded = payment !== null;
  const proofAttached =
    payment !== null &&
    (payment.hasProof === true ||
      payment.status === "pending_verification" ||
      payment.status === "approved");
  const paymentVerified = payment !== null && isTerminalPaymentStatus(payment.status);

  // --- Blockers, each attributed to the module that must clear it ----------
  if (isTerminalStatus(status)) {
    blockers.push({
      code: "registration_terminal",
      owner: "registration",
      message: `This registration is ${status} and cannot be confirmed.`,
    });
  } else if (status === "rejected") {
    blockers.push({
      code: "registration_rejected",
      owner: "registration",
      message: "This registration was rejected. Reopen it before confirming.",
    });
  }

  if (input.registration.duplicateUnresolved === true && !confirmed) {
    blockers.push({
      code: "duplicate_unresolved",
      owner: "registration",
      message: "A possible duplicate is still unresolved.",
    });
  }

  if (paymentRequired && !confirmed) {
    if (payment === null) {
      blockers.push({
        code: "payment_missing",
        owner: "payment",
        message: "No payment has been recorded for this registration.",
      });
    } else if (payment.status === "rejected") {
      blockers.push({
        code: "payment_rejected",
        owner: "payment",
        message: "The payment was rejected.",
      });
    } else if (!paymentVerified) {
      blockers.push({
        code: "payment_unverified",
        owner: "payment",
        message: "The payment has not been verified yet.",
      });
    }
  }

  if (input.capacity && input.capacity.isFull && !confirmed && status !== "approved") {
    blockers.push({
      code: "capacity_full",
      owner: "capacity",
      message: input.capacity.reason,
    });
  }

  // The registration machine, not this module, decides whether Confirm is a
  // legal move at all.
  const transition = confirmed ? null : evaluateTransition(status, "approved");
  if (transition && !transition.allowed && !isTerminalStatus(status) && status !== "rejected") {
    blockers.push({
      code: "transition_illegal",
      owner: "registration",
      message: transition.message,
    });
  }

  const unblocked = blockers.length === 0;
  const transitionLegal = transition?.allowed === true;

  // --- State ---------------------------------------------------------------
  let state: ConfirmationState;
  if (confirmed) state = "confirmed";
  else if (!intakeLive || blockers.some((b) => b.code === "transition_illegal")) state = "blocked";
  else if (blockers.some((b) => b.code === "duplicate_unresolved" || b.code === "capacity_full"))
    state = "blocked";
  // A form that never asked for money is not on the confirmation path at all:
  // the Phase 2 approve action already owns it. Strictly additive.
  else if (!paymentRequired) state = "not_applicable";
  else if (payment === null) state = "awaiting_payment";
  else if (payment.status === "rejected") state = "blocked";
  else if (payment.status === "submitted") state = "awaiting_payment";
  else if (payment.status === "pending_verification") state = "awaiting_verification";
  else state = transitionLegal ? "ready" : "blocked";

  const canConfirm = state === "ready" && unblocked && transitionLegal;

  // --- Next action ---------------------------------------------------------
  let nextAction: ConfirmationNextAction;
  if (state === "confirmed") nextAction = action("none");
  else if (canConfirm) nextAction = action("confirm_registration");
  else if (status === "rejected") nextAction = action("reopen_registration");
  else if (isTerminalStatus(status)) nextAction = action("none");
  else if (blockers.some((b) => b.code === "duplicate_unresolved"))
    nextAction = action("resolve_duplicate");
  else if (payment?.status === "rejected") nextAction = action("resolve_payment_rejection");
  else if (blockers.some((b) => b.code === "capacity_full")) nextAction = action("free_capacity");
  else if (state === "awaiting_verification")
    nextAction =
      paymentMethod === "gateway"
        ? { code: "verify_payment", ...GATEWAY_AWAIT_ACTION }
        : action("verify_payment");
  else if (state === "awaiting_payment")
    nextAction = paymentRecorded
      ? awaitPaymentAction("await_payment_proof", paymentMethod)
      : awaitPaymentAction("await_payment_submission", paymentMethod);
  else nextAction = action("none");

  return {
    state,
    canConfirm,
    blockers: Object.freeze(blockers),
    proposedTransition: canConfirm ? { from: status, to: "approved" } : null,
    nextAction,
    readinessScore: scoreReadiness({
      paymentRequired,
      intakeLive,
      paymentRecorded,
      proofAttached,
      paymentVerified,
      unblocked,
      confirmed,
    }),
    paymentRequired,
  };
}

// ---------------------------------------------------------------------------
// Registration number
// ---------------------------------------------------------------------------

/** Prefix of the human-facing registration number. */
export const REGISTRATION_NUMBER_PREFIX = "REG";

/**
 * Legacy global registration number for event-only registrations that have no
 * tournament to scope a prefix to. Tournament registrations and event
 * registrations with tournament entries use the stored tournament-scoped
 * `registration_number` (`OPE-0001`) — never this formatter, which would
 * substitute a generic sequence for the canonical number.
 *
 * Mirrored exactly by `public.registration_confirmation_number` in SQL; the two
 * must produce the same string for the same sequence.
 */
export function formatRegistrationNumber(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence <= 0) {
    throw new RangeError('"sequence" must be a positive integer');
  }
  return `${REGISTRATION_NUMBER_PREFIX}-${String(sequence).padStart(6, "0")}`;
}

export const CONFIRMATION_STATE_LABELS: Readonly<Record<ConfirmationState, string>> = Object.freeze(
  {
    not_applicable: "No confirmation needed",
    awaiting_payment: "Awaiting payment",
    awaiting_verification: "Awaiting verification",
    ready: "Ready to confirm",
    confirmed: "Confirmed",
    blocked: "Blocked",
  },
);
