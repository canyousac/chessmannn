// Mobile public status page — pure derivation of the registrant-facing
// workflow timeline.
//
// This module owns nothing: it reads the same authoritative facts the public
// status payload already carries (registration status, approval mode, payment
// fact, registration number) and maps them to the four steps the mobile
// reference renders. No fetching, no persistence, no new rules.

import { participantPaymentStatusLabel } from "@/lib/payment";
import type { PaymentMethod, PaymentStatus } from "@/lib/payment/types";
import type {
  RegistrationApprovalMode,
  RegistrationStatus,
} from "@/services/registration/registration.types";

/** Visual state of a single timeline step. */
export type StatusStepState = "done" | "pending" | "skipped" | "not_needed";

export interface StatusStep {
  key: "submitted" | "payment" | "confirmation" | "number";
  title: string;
  sub: string;
  state: StatusStepState;
  /** Uppercase pill; omitted for the always-complete intake step. */
  tag: string | null;
}

export interface StatusTimelineInput {
  status: RegistrationStatus;
  approvalMode: RegistrationApprovalMode;
  paymentRequired: boolean;
  paymentStatus: PaymentStatus | null;
  paymentMethod: PaymentMethod | null;
  registrationNumber: string | null;
  /** Already-formatted submission timestamp, so this stays locale-agnostic. */
  submittedAtLabel: string;
  /** Wording differs slightly for event-level registrations. */
  entryNoun: "tournament" | "event";
  /**
   * Real, already-formatted entry fee (e.g. "₹300"), when the entry is paid.
   * Only used for copy — the requirement itself comes from `paymentRequired`.
   */
  paymentAmountLabel?: string | null;
}

const CONFIRMED: readonly RegistrationStatus[] = ["approved", "checked_in"];

export function resolveStatusTimeline(input: StatusTimelineInput): StatusStep[] {
  const confirmed = CONFIRMED.includes(input.status);
  const rejected = input.status === "rejected" || input.status === "withdrawn";
  const noun = input.entryNoun;

  const submitted: StatusStep = {
    key: "submitted",
    title: "Registration submitted",
    sub: input.submittedAtLabel,
    state: "done",
    tag: null,
  };

  let payment: StatusStep;
  if (!input.paymentRequired) {
    payment = {
      key: "payment",
      title: "Payment",
      sub: `Not required for this ${noun}`,
      state: "skipped",
      tag: "SKIPPED",
    };
  } else if (input.paymentStatus === null) {
    // A paid entry with no payment yet: the registrant skipped the payment
    // step and must still pay. Never "not required".
    payment = {
      key: "payment",
      title: "Payment",
      sub: input.paymentAmountLabel
        ? `Payment of ${input.paymentAmountLabel} is still required`
        : "Payment is still required",
      state: "pending",
      tag: "PAYMENT REQUIRED",
    };
  } else if (input.paymentStatus === "approved") {
    payment = {
      key: "payment",
      title: "Payment",
      sub: "Your payment has been verified",
      state: "done",
      tag: "VERIFIED",
    };
  } else {
    const label = participantPaymentStatusLabel(input.paymentStatus, {
      method: input.paymentMethod,
    });
    payment = {
      key: "payment",
      title: "Payment",
      sub: label,
      state: "pending",
      tag: input.paymentStatus === "rejected" ? "ACTION NEEDED" : "PENDING",
    };
  }

  // When organizer confirmation is not required (auto approval), the step is
  // omitted entirely — no marker, line, title, description or badge. The
  // timeline goes straight from Payment to Registration number.
  let confirmation: StatusStep | null;
  if (input.approvalMode === "auto") {
    confirmation = null;
  } else if (confirmed) {
    confirmation = {
      key: "confirmation",
      title: "Organizer confirmation",
      sub: "The organizer has confirmed your place",
      state: "done",
      tag: "CONFIRMED",
    };
  } else if (rejected) {
    confirmation = {
      key: "confirmation",
      title: "Organizer confirmation",
      sub: "The organizer could not accept this registration",
      state: "pending",
      tag: "NOT APPROVED",
    };
  } else {
    confirmation = {
      key: "confirmation",
      title: "Organizer confirmation",
      sub: "The organizer is reviewing your registration",
      state: "pending",
      tag: "PENDING",
    };
  }

  const number: StatusStep = input.registrationNumber
    ? {
        key: "number",
        title: "Registration number",
        sub: input.registrationNumber,
        state: "done",
        tag: "ISSUED",
      }
    : {
        key: "number",
        title: "Registration number",
        sub: `Issued once the ${noun} roster is finalized`,
        state: "pending",
        tag: "PENDING",
      };

  return [submitted, payment, ...(confirmation ? [confirmation] : []), number];
}
