// Player-facing summary of a registration + its payment.
//
// Pure. The public registration flow keeps a localStorage snapshot so a refresh
// never restarts the form, but that snapshot is a *resume hint*, never the
// source of truth for money. Whenever the server has answered with live payment
// context, this module derives the displayed status from that answer; the
// snapshot is used only as an offline fallback.
//
// No new statuses are introduced: the payment state machine (`status.ts`) and
// the registration state machine (`@/lib/registration/status`) stay authoritative.

import type { RegistrationStatus } from "@/services/registration/registration.types";

import { describePaymentConfirmation, type PaymentConfirmationCopy } from "./public";
import { participantPaymentStatusLabel } from "./participantWording";
import type { PaymentMethod, PaymentStatus } from "./types";

/** Registrant-facing wording for the existing registration statuses. */
export const PUBLIC_REGISTRATION_STATUS_LABELS: Readonly<Record<RegistrationStatus, string>> =
  Object.freeze({
    pending: "Pending review",
    payment_pending: "Awaiting payment",
    waitlisted: "Waiting list",
    approved: "Confirmed",
    checked_in: "Checked in",
    rejected: "Rejected",
    cancelled: "Cancelled",
    withdrawn: "Withdrawn",
  });

export function publicRegistrationStatusLabel(status: RegistrationStatus): string {
  return PUBLIC_REGISTRATION_STATUS_LABELS[status] ?? "Pending review";
}

/** The live payment row as exposed by the public payment context. */
export interface LivePublicPaymentState {
  status: PaymentStatus;
  amount: number;
  currency: string;
  utr: string | null;
  hasScreenshot: boolean;
  reuploadRequestedAt: string | null;
  verificationNote: string | null;
}

export interface LivePublicPaymentContextInput {
  reference: string;
  registrationStatus: RegistrationStatus;
  /** Method resolved server-side; drives participant wording only. */
  method: PaymentMethod | null;
  formattedAmount: string;
  payment: LivePublicPaymentState | null;
}

/** The snapshot kept by the resume flow. Fallback only. */
export interface PublicPaymentSnapshotInput {
  reference: string;
  paymentStatus: PaymentStatus;
  formattedAmount: string;
  utr: string | null;
}

export interface PublicPaymentSummaryView extends PaymentConfirmationCopy {
  reference: string;
  paymentStatus: PaymentStatus;
  formattedAmount: string;
  utr: string | null;
  /** The organizer's reason, when they recorded one. */
  note: string | null;
}

export interface PublicRegistrationSummary {
  /** Where the displayed values came from. `live` whenever the server answered. */
  source: "live" | "snapshot";
  registrationStatus: RegistrationStatus;
  registrationStatusLabel: string;
  payment: PublicPaymentSummaryView | null;
}

export interface PublicRegistrationSummaryInput {
  /** Live server context for this registration, when it has been fetched. */
  live: LivePublicPaymentContextInput | null;
  /** Snapshot from the submission / resume flow. */
  snapshot: PublicPaymentSnapshotInput | null;
  /** Registration status recorded in the snapshot receipt. */
  snapshotRegistrationStatus: RegistrationStatus;
}

/**
 * Derives what the registrant sees. Live server state always wins — a payment
 * the organizer has since rejected must never keep showing "Pending
 * verification" because an older snapshot said so.
 */
export function derivePublicRegistrationSummary(
  input: PublicRegistrationSummaryInput,
): PublicRegistrationSummary {
  const { live, snapshot, snapshotRegistrationStatus } = input;

  if (live) {
    const registrationStatus = live.registrationStatus;
    const payment = live.payment;
    return {
      source: "live",
      registrationStatus,
      registrationStatusLabel: publicRegistrationStatusLabel(registrationStatus),
      payment: payment
        ? {
            ...describePaymentConfirmation(payment.status),
            statusLabel: participantPaymentStatusLabel(payment.status, {
              method: live.method,
              reuploadRequestedAt: payment.reuploadRequestedAt,
              hasScreenshot: payment.hasScreenshot,
            }),
            reference: live.reference,
            paymentStatus: payment.status,
            formattedAmount: live.formattedAmount,
            utr: payment.utr,
            note: payment.verificationNote,
          }
        : null,
    };
  }

  return {
    source: "snapshot",
    registrationStatus: snapshotRegistrationStatus,
    registrationStatusLabel: publicRegistrationStatusLabel(snapshotRegistrationStatus),
    payment: snapshot
      ? {
          ...describePaymentConfirmation(snapshot.paymentStatus),
          reference: snapshot.reference,
          paymentStatus: snapshot.paymentStatus,
          formattedAmount: snapshot.formattedAmount,
          utr: snapshot.utr,
          note: null,
        }
      : null,
  };
}
