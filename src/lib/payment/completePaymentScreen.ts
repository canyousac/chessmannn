// Pure helpers for the shared "Complete your payment" screen.

import type { PaymentMethod } from "@/lib/payment/types";

/**
 * Whether the status page shows the "Complete your payment" screen for a
 * manual (UPI QR / bank transfer) payment. The pay button only opens the
 * existing proof-upload payment step; the organizer still verifies the proof.
 */
export function showsManualCompletePayment(input: {
  canPay: boolean;
  requirementMethod: PaymentMethod | null;
}): boolean {
  return input.canPay && input.requirementMethod !== null && input.requirementMethod !== "gateway";
}

/** Button/footnote copy for the pay card, by how the payment is made. */
export function completePaymentCopy(kind: "payu" | "manual"): {
  payingLabel: string;
  note: string;
} {
  return kind === "manual"
    ? {
        payingLabel: "Opening payment…",
        note: "You will see the organizer's payment QR code, then upload your payment screenshot.",
      }
    : {
        payingLabel: "Opening PayU…",
        note: "You will be taken to PayU's secure page to complete the payment.",
      };
}

/** Shared formatting so both pages render the schedule the same way. */
export function formatCompletePaymentDate(startDate: string | null | undefined): string | null {
  if (!startDate) return null;
  const d = new Date(`${startDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export interface RowLike {
  key: string;
  label: string;
  display: string;
  answered: boolean;
}

function pick(rows: readonly RowLike[], test: RegExp): string | null {
  const row = rows.find((r) => r.answered && (test.test(r.key) || test.test(r.label)));
  return row ? row.display : null;
}

export function participantFromRows(rows: readonly RowLike[]) {
  const name = pick(rows, /full.?name|player.?name|^name$|participant/i) ?? pick(rows, /name/i);
  const contact = [pick(rows, /e-?mail/i), pick(rows, /phone|mobile|whatsapp/i)]
    .filter(Boolean)
    .join(" · ");
  return { name, contact: contact || null };
}

export type CompletePaymentStage = "pay" | "review";

/**
 * Whether the status page shows the shared screen in its "payment under
 * review" stage: a manual (QR / bank transfer) proof waiting for the
 * organizer. Display only — the organizer's decision stays authoritative.
 */
export function showsManualPaymentReview(input: {
  outcome: string;
  paymentStatus: string | null;
  paymentMethod: PaymentMethod | null;
}): boolean {
  return (
    input.outcome !== "confirmed" &&
    input.outcome !== "rejected" &&
    input.paymentStatus === "pending_verification" &&
    input.paymentMethod !== null &&
    input.paymentMethod !== "gateway"
  );
}

/** Heading copy for each stage of the shared screen. */
export function completePaymentHeader(
  stage: CompletePaymentStage,
  reviewKind: "payment" | "registration" = "payment",
): {
  title: string;
  tag: string;
  found: string;
} {
  return stage === "review"
    ? reviewKind === "registration"
      ? {
          title: "Registration under review",
          tag: "Awaiting approval",
          found:
            "Your registration is with the organizer for review. We will update this page when there is a decision.",
        }
      : {
          title: "Payment under review",
          tag: "Awaiting verification",
          found:
            "We received your payment proof. The organizer will verify it and confirm your registration.",
        }
    : {
        title: "Complete your payment",
        tag: "Payment pending",
        found:
          "We found your registration, so we picked up where you left off. There is no need to register again.",
      };
}
