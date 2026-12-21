// @vitest-environment jsdom
// Regression: an organizer rejection must reach the player-facing registration
// page. The resume snapshot in localStorage is only a "where did I get to"
// hint; the live public payment context is the source of truth for money.
//
// pending_verification → organizer rejects → payment row = rejected →
// player reloads → the page shows "Payment rejected".

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The panel links to the status page; routing is not under test here.
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#status">{children}</a>,
}));

import { ConfirmationPanel } from "@/components/registration/public/ConfirmationPanel";
import {
  derivePublicRegistrationSummary,
  type LivePublicPaymentState,
  type PublicRegistrationSummaryInput,
} from "@/lib/payment";
import type { PublicRegistrationReceipt } from "@/services/registration/publicRegistration.types";

afterEach(() => cleanup());

const RECEIPT: PublicRegistrationReceipt = {
  reference: "5767A9E0",
  registrationToken: "reg-token",
  status: "pending",
  waitlistPosition: null,
  duplicateNotice: null,
  confirmationMessage: null,
};

/** The snapshot the browser kept from the moment proof was uploaded. */
const STALE_SNAPSHOT: PublicRegistrationSummaryInput["snapshot"] = {
  reference: "5767A9E0",
  paymentStatus: "pending_verification",
  formattedAmount: "₹500.00",
  utr: "UTR123",
};

function livePayment(overrides: Partial<LivePublicPaymentState> = {}): LivePublicPaymentState {
  return {
    status: "pending_verification",
    amount: 500,
    currency: "INR",
    utr: "UTR123",
    hasScreenshot: true,
    reuploadRequestedAt: null,
    verificationNote: null,
    ...overrides,
  };
}

function summary(
  payment: LivePublicPaymentState | null,
  options: {
    registrationStatus?: PublicRegistrationSummaryInput["snapshotRegistrationStatus"];
  } = {},
) {
  return derivePublicRegistrationSummary({
    live: {
      reference: "5767A9E0",
      registrationStatus: options.registrationStatus ?? "pending",
      method: "upi_qr",
      formattedAmount: "₹500.00",
      payment,
    },
    snapshot: STALE_SNAPSHOT,
    snapshotRegistrationStatus: "pending",
  });
}

describe("player-facing payment status derivation", () => {
  it("shows the rejection even when the resume snapshot still says pending", () => {
    const derived = summary(
      livePayment({ status: "rejected", verificationNote: "Screenshot did not match the amount." }),
    );
    expect(derived.source).toBe("live");
    expect(derived.payment?.paymentStatus).toBe("rejected");
    expect(derived.payment?.statusLabel).toBe("Payment rejected");
    expect(derived.payment?.note).toBe("Screenshot did not match the amount.");
  });

  it("keeps showing pending verification while the payment really is pending", () => {
    const derived = summary(livePayment());
    expect(derived.payment?.statusLabel).toBe("Awaiting verification");
  });

  it("shows the approved state for a verified payment", () => {
    const derived = summary(livePayment({ status: "approved" }));
    expect(derived.payment?.paymentStatus).toBe("approved");
    expect(derived.payment?.statusLabel).toBe("Payment verified");
  });

  it("re-upload requested returns to the awaiting-proof wording, registration still active", () => {
    const derived = summary(
      livePayment({
        status: "submitted",
        hasScreenshot: false,
        reuploadRequestedAt: "2026-08-23T10:00:00Z",
      }),
    );
    expect(derived.payment?.statusLabel).toBe("Needs re-upload");
    expect(derived.registrationStatusLabel).toBe("Pending review");
  });

  it("a re-uploaded screenshot is pending verification again", () => {
    const derived = summary(livePayment({ status: "pending_verification", hasScreenshot: true }));
    expect(derived.payment?.paymentStatus).toBe("pending_verification");
    expect(derived.payment?.statusLabel).toBe("Awaiting verification");
  });

  it("uses the live registration status, not the snapshot receipt", () => {
    const derived = summary(livePayment({ status: "rejected" }), {
      registrationStatus: "rejected",
    });
    expect(derived.registrationStatus).toBe("rejected");
    expect(derived.registrationStatusLabel).toBe("Rejected");
  });

  it("falls back to the snapshot only when the server has not answered", () => {
    const derived = derivePublicRegistrationSummary({
      live: null,
      snapshot: STALE_SNAPSHOT,
      snapshotRegistrationStatus: "pending",
    });
    expect(derived.source).toBe("snapshot");
    expect(derived.payment?.paymentStatus).toBe("pending_verification");
  });
});

describe("ConfirmationPanel rendering", () => {
  it("renders the rejected payment status and organizer note after a reload", () => {
    render(
      <ConfirmationPanel
        receipt={RECEIPT}
        tournamentName="Spring Open"
        summary={summary(
          livePayment({ status: "rejected", verificationNote: "Amount did not match." }),
        )}
      />,
    );
    expect(screen.getAllByText("Payment rejected").length).toBeGreaterThan(0);
    expect(screen.getByText("Amount did not match.")).toBeTruthy();
    expect(screen.queryByText("Pending verification")).toBeNull();
  });

  it("still renders the pending wording for a pending payment", () => {
    render(
      <ConfirmationPanel
        receipt={RECEIPT}
        tournamentName="Spring Open"
        summary={summary(livePayment())}
      />,
    );
    expect(screen.getAllByText("Awaiting verification").length).toBeGreaterThan(0);
    expect(screen.getByText("Pending review")).toBeTruthy();
  });
});
