import { describe, expect, it } from "vitest";
import { canEditParticipantDetails } from "@/lib/registration/participantEdit";

describe("registrant can edit participant details before paying", () => {
  it("allows editing while payment is still pending", () =>
    expect(
      canEditParticipantDetails({ registrationStatus: "pending", paymentStatus: "submitted" }),
    ).toBe(true));
  it("allows editing when no payment was started", () =>
    expect(
      canEditParticipantDetails({ registrationStatus: "payment_pending", paymentStatus: null }),
    ).toBe(true));
  it("blocks editing once the payment is approved", () =>
    expect(
      canEditParticipantDetails({ registrationStatus: "pending", paymentStatus: "approved" }),
    ).toBe(false));
  it("blocks editing while the organizer reviews a payment", () =>
    expect(
      canEditParticipantDetails({
        registrationStatus: "pending",
        paymentStatus: "pending_verification",
      }),
    ).toBe(false));
  it("blocks editing an approved registration", () =>
    expect(canEditParticipantDetails({ registrationStatus: "approved", paymentStatus: null })).toBe(
      false,
    ));
  it("blocks editing a rejected registration", () =>
    expect(
      canEditParticipantDetails({ registrationStatus: "rejected", paymentStatus: "submitted" }),
    ).toBe(false));
});
