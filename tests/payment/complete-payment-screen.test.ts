import { describe, expect, it } from "vitest";
import {
  completePaymentCopy,
  completePaymentHeader,
  formatCompletePaymentDate,
  showsManualCompletePayment,
  showsManualPaymentReview,
  participantFromRows,
} from "@/lib/payment/completePaymentScreen";

describe("Complete your payment screen helpers", () => {
  it("picks the participant name and contact from submitted answers", () => {
    const out = participantFromRows([
      { key: "full_name", label: "Full name", display: "Mahesh Naik", answered: true },
      { key: "email", label: "Email", display: "m@x.in", answered: true },
      { key: "phone", label: "Phone", display: "+91 98765 43210", answered: true },
    ]);
    expect(out).toEqual({ name: "Mahesh Naik", contact: "m@x.in · +91 98765 43210" });
  });
  it("returns no date for a missing schedule", () =>
    expect(formatCompletePaymentDate(null)).toBeNull());
});

describe("Manual (QR) payments on the status page", () => {
  it("shows the Complete your payment screen for a due UPI QR payment", () =>
    expect(showsManualCompletePayment({ canPay: true, requirementMethod: "upi_qr" })).toBe(true));
  it("leaves PayU gateway payments to the gateway resume screen", () =>
    expect(showsManualCompletePayment({ canPay: true, requirementMethod: "gateway" })).toBe(false));
  it("does not show it when no payment is due", () =>
    expect(showsManualCompletePayment({ canPay: false, requirementMethod: "upi_qr" })).toBe(false));
  it("tells QR payers they will upload a screenshot, not visit PayU", () =>
    expect(completePaymentCopy("manual").note).not.toMatch(/PayU/));
  it("uses approval-specific copy for free registration review", () => {
    expect(completePaymentHeader("review", "registration")).toMatchObject({
      title: "Registration under review",
      tag: "Awaiting approval",
    });
  });
  it("keeps payment verification copy for proof review", () => {
    expect(completePaymentHeader("review", "payment").title).toBe("Payment under review");
  });
});

describe("QR payment proof under review on the status page", () => {
  it("shows the review stage for a UPI QR proof awaiting verification", () =>
    expect(
      showsManualPaymentReview({
        outcome: "pending",
        paymentStatus: "pending_verification",
        paymentMethod: "upi_qr",
      }),
    ).toBe(true));
  it("leaves PayU confirmations to the gateway screen", () =>
    expect(
      showsManualPaymentReview({
        outcome: "pending",
        paymentStatus: "pending_verification",
        paymentMethod: "gateway",
      }),
    ).toBe(false));
  it("does not show it once the registration is confirmed", () =>
    expect(
      showsManualPaymentReview({
        outcome: "confirmed",
        paymentStatus: "pending_verification",
        paymentMethod: "upi_qr",
      }),
    ).toBe(false));
});
