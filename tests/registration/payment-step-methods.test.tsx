// @vitest-environment jsdom
// Phase 6.3 P1 #2 — rendered payment-method isolation for the Registration
// Center payment step.
//
// These assert the REAL rendered DOM of `PaymentStep`: a manual (qr_upi)
// tournament never shows the Cashfree checkout, and a Cashfree tournament never
// shows QR / UPI details, the UTR field or any proof upload affordance.
// No source-string matching, no network, no payment API call.

import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PaymentStep } from "@/components/registration/public/PaymentStep";
import type { PublicPaymentContext } from "@/services/payment/payment.types";

// Storage is the only external dependency of the manual path.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({
        getPublicUrl: () => ({ data: { publicUrl: "https://example.test/qr.png" } }),
        upload: async () => ({ error: null }),
      }),
    },
  },
}));

// The checkout panel is rendered for real; only its server calls are stubbed so
// no payment intent is ever prepared and no provider is contacted.
vi.mock("@tanstack/react-start", () => ({
  useServerFn: () => async () => {
    throw new Error("server functions are not called in this test");
  },
}));
vi.mock("@/services/payment/cashfreeCheckout.functions", () => ({
  startCashfreeCheckout: () => Promise.resolve(null),
  syncCashfreeCheckout: () => Promise.resolve(null),
}));
vi.mock("@/services/payment/payuCheckout.functions", () => ({
  startPayuCheckout: () => Promise.resolve(null),
}));
vi.mock("@/components/payment/cashfree-sdk", () => ({
  openCashfreeCheckout: async () => undefined,
}));

afterEach(() => cleanup());

function manualContext(): PublicPaymentContext {
  return {
    registration: {
      reference: "REG-1",
      status: "payment_pending",
      tournamentName: "Spring Open",
      approvalMode: "manual",
    },
    requirement: {
      required: true,
      ready: true,
      amount: 500,
      currency: "INR",
      formattedAmount: "₹500.00",
      provider: "qr_upi",
      method: "upi_qr",
      requiresProofUpload: true,
      reason: "Entry fee is due",
    },
    instructions: {
      organizationName: "Gambit Club",
      upiId: "gambit@upi",
      accountHolderName: "Gambit Club",
      mobileNumber: null,
      qrImagePath: "org/qr.png",
      text: ["Pay using any UPI app."],
    },
    payment: null,
    gateway: { enabled: false, provider: "qr_upi", mode: null, reason: "not_a_gateway_provider" },
    allowPayLater: false,
    uploadPrefix: "org-1/token-1",
    proofBucket: "payment-proofs",
    qrBucket: "payment-qr",
  } as PublicPaymentContext;
}

function gatewayContext(): PublicPaymentContext {
  const base = manualContext();
  return {
    ...base,
    requirement: {
      ...base.requirement,
      provider: "cashfree",
      method: "gateway",
      requiresProofUpload: false,
    },
    // Mirrors the Phase 6.3 P1 #3 decoration: no manual data reaches a
    // Cashfree participant.
    instructions: {
      organizationName: "Gambit Club",
      upiId: null,
      accountHolderName: null,
      mobileNumber: null,
      qrImagePath: null,
      text: [],
    },
    gateway: { enabled: true, provider: "cashfree", mode: "sandbox", reason: "enabled" },
  } as PublicPaymentContext;
}

function renderStep(context: PublicPaymentContext) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PaymentStep
        context={context}
        submitting={false}
        error={null}
        onSubmit={vi.fn()}
        onSkip={vi.fn()}
        registrationToken="token-1"
      />
    </QueryClientProvider>,
  );
}

describe("PaymentStep — manual qr_upi tournament", () => {
  it("renders the manual QR / UPI payment experience", () => {
    renderStep(manualContext());

    expect(screen.getByAltText(/qr code/i)).toBeTruthy();
    expect(screen.getByText("gambit@upi")).toBeTruthy();
    expect(screen.getByText(/pay using any upi app/i)).toBeTruthy();
    expect(screen.getByLabelText(/transaction id/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /submit payment proof/i })).toBeTruthy();
  });

  it("never renders the Cashfree checkout panel", () => {
    renderStep(manualContext());

    expect(screen.queryByRole("button", { name: /pay ₹/i })).toBeNull();
    expect(screen.queryByText(/secure checkout/i)).toBeNull();
    expect(screen.queryByText(/cashfree/i)).toBeNull();
  });
});

describe("PaymentStep — Cashfree gateway tournament", () => {
  it("renders the hosted checkout panel with the Pay CTA", () => {
    renderStep(gatewayContext());

    expect(screen.getByRole("button", { name: /pay ₹500\.00/i })).toBeTruthy();
    expect(screen.getAllByText(/secure checkout/i).length).toBeGreaterThan(0);
  });

  it("never renders manual QR, UPI details, UTR or proof upload", () => {
    renderStep(gatewayContext());

    expect(screen.queryByAltText(/qr code/i)).toBeNull();
    expect(screen.queryByText("gambit@upi")).toBeNull();
    expect(screen.queryByText(/pay using any upi app/i)).toBeNull();
    expect(screen.queryByLabelText(/transaction id/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /submit payment proof/i })).toBeNull();
    expect(screen.queryByText(/upload payment proof/i)).toBeNull();
    expect(screen.queryByText(/screenshot/i)).toBeNull();
  });
});
