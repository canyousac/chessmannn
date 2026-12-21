import { describe, expect, it } from "vitest";
import { canCompletePayment } from "@/lib/registration/completePayment";

const base = {
  registrationStatus: "pending",
  feeRequired: true,
  paymentStatus: null,
  paymentMethod: null,
} as const;

describe("Complete payment visibility", () => {
  it("shows for a skipped payment", () => expect(canCompletePayment(base)).toBe(true));
  it("shows for a pending gateway checkout", () =>
    expect(
      canCompletePayment({ ...base, paymentStatus: "submitted", paymentMethod: "gateway" }),
    ).toBe(true));
  it("shows after a failed gateway attempt", () =>
    expect(
      canCompletePayment({ ...base, paymentStatus: "rejected", paymentMethod: "gateway" }),
    ).toBe(true));
  it("shows for manual payment still awaiting proof", () =>
    expect(
      canCompletePayment({ ...base, paymentStatus: "submitted", paymentMethod: "upi_qr" }),
    ).toBe(true));
  it("hides once paid", () =>
    expect(
      canCompletePayment({ ...base, paymentStatus: "approved", paymentMethod: "gateway" }),
    ).toBe(false));
  it("hides while the organizer verifies a manual payment", () =>
    expect(
      canCompletePayment({
        ...base,
        paymentStatus: "pending_verification",
        paymentMethod: "upi_qr",
      }),
    ).toBe(false));
  it("hides when no payment is required", () =>
    expect(canCompletePayment({ ...base, feeRequired: false })).toBe(false));
  for (const s of ["rejected", "cancelled", "withdrawn"])
    it(`hides for a ${s} registration`, () =>
      expect(
        canCompletePayment({
          ...base,
          registrationStatus: s,
          paymentStatus: "submitted",
          paymentMethod: "gateway",
        }),
      ).toBe(false));
});
