// Cashfree Phase 5 — the participant checkout state machine.
//
// Pure TypeScript: no React, no Supabase, no provider SDK. The participant UI
// renders whatever this module derives, so the states are testable without a
// browser and identical on every surface.
//
// The browser is NEVER authoritative: `awaiting_confirmation` is what a
// returning payer sees, and only a verified webhook (or a server-side
// re-verification of the provider's own API) can move the state to `paid`.

import type { PaymentStatus } from "./types";

/**
 * What the payer is looking at.
 *
 *   idle                  — nothing started; the "Pay" CTA is shown
 *   creating_order        — server is opening the provider order
 *   redirecting           — hosted checkout is being opened
 *   awaiting_confirmation — payer came back; we are waiting for verified truth
 *   paid                  — payment verified server-side
 *   failed                — provider reported a failed/cancelled payment
 *   unavailable           — checkout cannot be offered right now
 */
export type CheckoutPhase =
  | "idle"
  | "creating_order"
  | "redirecting"
  | "awaiting_confirmation"
  | "paid"
  | "failed"
  | "unavailable";

export interface CheckoutStateInput {
  /** Server-resolved payment status, when a payment row exists. */
  paymentStatus: PaymentStatus | null;
  /**
   * Phase 7.6 — the freshest server-authoritative payment status, as returned by
   * the reconciliation poll (`syncCashfreeCheckout`). When present it wins over
   * the (possibly stale) loader status, so a payment that the provider has
   * already failed/settled leaves the "confirming" state immediately.
   */
  syncedPaymentStatus?: PaymentStatus | null;
  /**
   * Phase 7.6 — the reconciliation result code. Only `no_order` changes the
   * derivation: it proves there is no gateway attempt to wait for, so the payer
   * gets the Pay CTA back instead of confirming forever. No attempt is created
   * by rendering this state.
   */
  syncResult?: string | null;
  /** True once the participant registration is confirmed. */
  registrationConfirmed: boolean;
  /** True while the server is creating/reusing the provider order. */
  starting: boolean;
  /** True once the hosted checkout has been opened for this attempt. */
  checkoutOpened: boolean;
  /** True when the payer has returned from the provider. */
  returned: boolean;
  /**
   * Phase 7.6 — true while an explicitly started (re)attempt has no fresh
   * server truth yet, so a previous attempt's `rejected` status must not be
   * re-rendered as a failure over the new attempt.
   */
  ignoreStaleFailure?: boolean;
  /**
   * Phase 7.7 — how long the payer has been waiting on an unresolved gateway
   * attempt, in milliseconds. Purely presentational: after
   * `PENDING_RECOVERY_AFTER_MS` the wait is explained and a safe, manual
   * "check payment status" action is offered. A pending payment is NEVER
   * converted to a failure by elapsed time.
   */
  pendingElapsedMs?: number;
  /** True while a manual server-authoritative status check is in flight. */
  checkingStatus?: boolean;
  /** True when the environment offers gateway checkout at all. */
  enabled: boolean;
  /** A non-recoverable message from the server, when any. */
  error?: string | null;
}

export interface CheckoutState {
  phase: CheckoutPhase;
  title: string;
  description: string;
  /** True when the primary CTA should be rendered. */
  canPay: boolean;
  /** True when the CTA is a retry of a failed attempt. */
  isRetry: boolean;
  /** True while the UI should keep polling the server for verified truth. */
  shouldPoll: boolean;
  /** True when a spinner/progress affordance belongs on screen. */
  busy: boolean;
  /**
   * Phase 7.7 — true when the safe "Check payment status" action belongs on
   * screen. That action only re-runs the existing server-side reconciliation:
   * it never creates an order, never increments the attempt count and never
   * decides the payment itself.
   */
  canCheckStatus: boolean;
}

/** Phase 7.7 — how long a pending attempt waits before the UI explains itself. */
export const PENDING_RECOVERY_AFTER_MS = 30_000;

/** Copy for a genuinely pending attempt that has outlived the quiet window. */
export const PENDING_RECOVERY: Pick<CheckoutState, "title" | "description"> = {
  title: "Payment still being confirmed",
  description:
    "Cashfree has not confirmed this payment yet. Please wait a little longer. Do not make another payment while this transaction is pending.",
};

const AWAITING: Pick<CheckoutState, "title" | "description"> = {
  title: "Confirming your payment",
  description:
    "We're checking your payment status. Please don't pay again — this page updates automatically.",
};

/**
 * Phase 7.7 — the pending wait, explained. Never terminal: an attempt that is
 * still pending stays pending no matter how long it has been observed.
 */
export function resolvePendingCopy(
  pendingElapsedMs = 0,
): Pick<CheckoutState, "title" | "description"> & { recovering: boolean } {
  const recovering = pendingElapsedMs >= PENDING_RECOVERY_AFTER_MS;
  return { ...(recovering ? PENDING_RECOVERY : AWAITING), recovering };
}

/**
 * Derives everything the checkout screen needs. Deliberately total: every input
 * combination produces a state, so the UI has no undefined branch.
 */
export function resolveCheckoutState(input: CheckoutStateInput): CheckoutState {
  // Phase 7.6 — the server is authoritative. The freshest reconciliation result
  // wins over the loader snapshot; the `?payment=` return marker never decides
  // the state on its own.
  const status = input.syncedPaymentStatus ?? input.paymentStatus ?? null;
  /** True when the server confirmed there is no gateway attempt to wait for. */
  const noAttempt = input.syncResult === "no_order";

  if (!input.enabled) {
    return {
      phase: "unavailable",
      title: "Online payment is not available",
      description:
        "Your registration has been saved. Please contact the organizer to arrange the entry fee.",
      canPay: false,
      isRetry: false,
      shouldPoll: false,
      busy: false,
      canCheckStatus: false,
    };
  }

  if (status === "approved" || input.registrationConfirmed) {
    return {
      phase: "paid",
      title: "Payment received",
      description: "Your payment is verified and your registration is confirmed.",
      canPay: false,
      isRetry: false,
      shouldPoll: false,
      busy: false,
      canCheckStatus: false,
    };
  }

  if (status === "rejected" && !input.ignoreStaleFailure) {
    return {
      phase: "failed",
      title: "Payment failed",
      description:
        input.error?.trim() ||
        "The payment was not completed. No money has been taken for this attempt — you can try again.",
      canPay: true,
      isRetry: true,
      shouldPoll: false,
      busy: false,
      canCheckStatus: false,
    };
  }

  if (input.starting) {
    return {
      phase: "creating_order",
      title: "Opening secure checkout",
      description: "Preparing your payment with the payment provider…",
      canPay: false,
      isRetry: false,
      shouldPoll: false,
      busy: true,
      canCheckStatus: false,
    };
  }

  // A returning payer waits only while a real, still-undecided attempt exists.
  if (input.returned && !noAttempt) {
    const pending = resolvePendingCopy(input.pendingElapsedMs);
    return {
      phase: "awaiting_confirmation",
      title: pending.title,
      description: pending.description,
      canPay: false,
      isRetry: false,
      shouldPoll: true,
      busy: true,
      canCheckStatus: pending.recovering && !input.checkingStatus,
    };
  }

  if (input.checkoutOpened && !noAttempt) {
    return {
      phase: "redirecting",
      title: "Complete your payment",
      description:
        "Finish the payment in the secure checkout window. Come back here once it is done.",
      canPay: false,
      isRetry: false,
      shouldPoll: true,
      busy: true,
      canCheckStatus:
        resolvePendingCopy(input.pendingElapsedMs).recovering && !input.checkingStatus,
    };
  }

  return {
    phase: "idle",
    title: "Pay the entry fee",
    description: "You will be taken to a secure checkout to pay the entry fee.",
    canPay: true,
    isRetry: false,
    shouldPoll: false,
    busy: false,
    canCheckStatus: false,
  };
}

/** Copy for the primary CTA, given the derived state. */
export function checkoutCtaLabel(state: CheckoutState, formattedAmount: string): string {
  if (state.isRetry) return `Retry payment ${formattedAmount}`;
  return `Pay ${formattedAmount}`;
}
