// Regression: a failed gateway payment (wrong UPI PIN, cancel, timeout) must not
// present the registration as rejected; the player retries on the same link.
import { describe, expect, it } from "vitest";
import { resolvePublicRegistrationOutcome } from "@/lib/registration/publicOutcome";
import { canCompletePayment } from "@/lib/registration/completePayment";

describe("gateway payment failure", () => {
  it("keeps the registration pending, not rejected", () => {
    expect(
      resolvePublicRegistrationOutcome({
        registrationStatus: "pending",
        paymentStatus: "rejected",
        paymentMethod: "gateway",
      }),
    ).toBe("pending");
  });
  it("offers Complete payment for the failed attempt", () => {
    expect(
      canCompletePayment({
        registrationStatus: "pending",
        feeRequired: true,
        paymentStatus: "rejected",
        paymentMethod: "gateway",
      }),
    ).toBe(true);
  });
  it("still shows a genuine organizer rejection of a manual payment", () => {
    expect(
      resolvePublicRegistrationOutcome({
        registrationStatus: "pending",
        paymentStatus: "rejected",
        paymentMethod: "upi_qr",
      }),
    ).toBe("rejected");
  });
  it("still shows a rejected registration row as rejected", () => {
    expect(
      resolvePublicRegistrationOutcome({
        registrationStatus: "rejected",
        paymentStatus: "rejected",
        paymentMethod: "gateway",
      }),
    ).toBe("rejected");
  });
  it("never downgrades a paid registration", () => {
    expect(
      resolvePublicRegistrationOutcome({
        registrationStatus: "approved",
        paymentStatus: "approved",
        paymentMethod: "gateway",
      }),
    ).toBe("confirmed");
    expect(
      canCompletePayment({
        registrationStatus: "approved",
        feeRequired: true,
        paymentStatus: "approved",
        paymentMethod: "gateway",
      }),
    ).toBe(false);
  });
});
