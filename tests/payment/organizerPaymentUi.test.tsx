// @vitest-environment jsdom
// Phase 7.4 — organizer payment UI is method-aware.
//
// These assert the REAL rendered DOM. A gateway (Cashfree) payment reads as an
// automatically processed payment: no Approve / Reject / Request re-upload, no
// proof viewer, no UTR verification. A manual (UPI / QR) payment keeps the
// existing organizer workflow byte-for-byte. Nothing here calls a server
// function, a provider, or the database.

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PaymentReviewPanel } from "@/components/payment/verification/PaymentReviewPanel";
import { PaymentTable } from "@/components/payment/verification/PaymentTable";
import { RegistrationDetailPanel } from "@/components/registration/inbox/RegistrationDetailPanel";
import { buildPaymentTimeline, type PaymentStatus } from "@/lib/payment";
import type {
  PaymentInboxRow,
  PaymentReviewDetail,
} from "@/services/payment/paymentVerification.functions";
import type { RegistrationDetail } from "@/services/registration/registrationInbox.functions";

afterEach(cleanup);

// jsdom has no matchMedia; the detail panel only uses it to pick a sheet side.
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }),
});

const BASE_ROW: PaymentInboxRow = {
  id: "pay-manual",
  registrationId: "reg-1",
  registrationNumber: "CM-001",
  playerName: "Manual Player",
  phone: "+91 90000 00001",
  status: "pending_verification",
  amount: 200,
  currency: "INR",
  utr: "123456789012",
  hasScreenshot: true,
  submittedAt: "2026-01-02T10:00:00.000Z",
  verifiedAt: null,
  reuploadRequestedAt: null,
  provider: "manual",
  method: "upi_qr",
  isGateway: false,
  providerOrderId: null,
  providerPaymentId: null,
  providerStatus: null,
  attemptCount: null,
  paidAt: null,
  failureReason: null,
};

function gatewayRow(overrides: Partial<PaymentInboxRow> = {}): PaymentInboxRow {
  return {
    ...BASE_ROW,
    id: "pay-gateway",
    playerName: "Gateway Player",
    registrationNumber: "CM-002",
    status: "approved",
    utr: null,
    hasScreenshot: false,
    provider: "cashfree",
    method: "gateway",
    isGateway: true,
    providerOrderId: "cmpay_abc_1",
    providerPaymentId: "cfpay_9999",
    providerStatus: "SUCCESS",
    attemptCount: 1,
    paidAt: "2026-01-02T10:05:00.000Z",
    failureReason: null,
    ...overrides,
  };
}

function detailFor(
  row: PaymentInboxRow,
  timelineEvents: readonly unknown[] = [],
): PaymentReviewDetail {
  return {
    payment: {
      ...row,
      provider: row.provider ?? "",
      method: row.method ?? "",
      payerNote: null,
      verificationNote: null,
      internalNotes: null,
      email: "player@example.test",
      registrationStatus: "payment_pending",
      screenshotUploadedAt: null,
      createdAt: "2026-01-02T09:59:00.000Z",
      updatedAt: "2026-01-02T10:05:00.000Z",
    },
    proofUrl: row.hasScreenshot ? "https://example.test/proof.png" : null,
    timeline: buildPaymentTimeline(timelineEvents as never),
    gatewayEvents: [],
  };
}

function renderPanel(detail: PaymentReviewDetail) {
  return render(
    <PaymentReviewPanel
      open
      loading={false}
      detail={detail}
      pending={false}
      decision={null}
      onDecisionChange={() => {}}
      onDecide={() => {}}
      onSaveReview={() => {}}
      onClose={() => {}}
    />,
  );
}

function expectNoManualActions() {
  expect(screen.queryByRole("button", { name: /approve payment/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /reject payment/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /request re-upload/i })).toBeNull();
}

describe("Phase 7.4 — A. Cashfree approved", () => {
  it("shows the provider/method indicator and gateway wording in the table", () => {
    render(
      <PaymentTable
        rows={[gatewayRow()]}
        selected={new Set()}
        activeId={null}
        onToggle={() => {}}
        onToggleAll={() => {}}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByText("Cashfree · Gateway")).toBeTruthy();
    expect(screen.getByText("Paid via Cashfree")).toBeTruthy();
  });

  it("shows read-only gateway details and no manual verification controls", () => {
    renderPanel(detailFor(gatewayRow()));

    const section = screen.getByRole("region", { name: /gateway payment/i });
    expect(within(section).getByText("Cashfree")).toBeTruthy();
    expect(within(section).getByText("Gateway")).toBeTruthy();
    expect(within(section).getByText("cmpay_abc_1")).toBeTruthy();
    expect(within(section).getByText("cfpay_9999")).toBeTruthy();
    expect(within(section).getByText("SUCCESS")).toBeTruthy();

    expect(
      screen.getByText("Automatically verified by Cashfree — no manual action required"),
    ).toBeTruthy();
    expectNoManualActions();
    expect(screen.queryByRole("region", { name: /payment screenshot/i })).toBeNull();
  });

  it("never renders a credential or signature", () => {
    const { container } = renderPanel(detailFor(gatewayRow()));
    const text = container.textContent ?? "";
    for (const forbidden of [
      "app_id",
      "App ID",
      "secret",
      "Secret",
      "signature",
      "Authorization",
    ]) {
      expect(text.includes(forbidden)).toBe(false);
    }
  });
});

describe("Phase 7.4 — B. Cashfree pending", () => {
  const pending = gatewayRow({
    status: "submitted" as PaymentStatus,
    providerPaymentId: null,
    providerStatus: "ACTIVE",
    paidAt: null,
  });

  it("reads as awaiting payment, not as a manual queue item", () => {
    render(
      <PaymentTable
        rows={[pending]}
        selected={new Set()}
        activeId={null}
        onToggle={() => {}}
        onToggleAll={() => {}}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByText("Awaiting payment")).toBeTruthy();
  });

  it("shows the provider status, hides empty rows and offers no manual action", () => {
    renderPanel(detailFor(pending));
    const section = screen.getByRole("region", { name: /gateway payment/i });
    expect(within(section).getByText("ACTIVE")).toBeTruthy();
    expect(within(section).queryByText("Provider payment ID")).toBeNull();
    expect(within(section).queryByText("Paid at")).toBeNull();
    expect(screen.getByText("Waiting for Cashfree confirmation")).toBeTruthy();
    expectNoManualActions();
  });
});

describe("Phase 7.4 — C. Cashfree rejected", () => {
  const failed = gatewayRow({
    status: "rejected",
    providerStatus: "FAILED",
    paidAt: null,
    failureReason: "Card declined by issuer",
  });

  it("reads as a failed payment with the provider reason and no manual action", () => {
    renderPanel(detailFor(failed));
    const section = screen.getByRole("region", { name: /gateway payment/i });
    expect(within(section).getByText("Payment failed")).toBeTruthy();
    expect(within(section).getByText("FAILED")).toBeTruthy();
    expect(within(section).getByText("Card declined by issuer")).toBeTruthy();
    expect(screen.getByText("Payment failed — no manual verification required")).toBeTruthy();
    expectNoManualActions();
  });
});

describe("Phase 7.4 — D/E. Manual payments are untouched", () => {
  it("keeps the proof viewer and every manual decision for a pending manual payment", () => {
    renderPanel(detailFor(BASE_ROW));
    expect(screen.getByRole("region", { name: /payment screenshot/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /approve payment/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /reject payment/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /request re-upload/i })).toBeTruthy();
    expect(screen.queryByRole("region", { name: /gateway payment/i })).toBeNull();
  });

  it("keeps the existing manual labels in the table", () => {
    render(
      <PaymentTable
        rows={[BASE_ROW, { ...BASE_ROW, id: "pay-manual-approved", status: "approved" }]}
        selected={new Set()}
        activeId={null}
        onToggle={() => {}}
        onToggleAll={() => {}}
        onOpen={() => {}}
      />,
    );
    expect(screen.getAllByText("UPI / QR").length).toBe(2);
    expect(screen.getByText("Awaiting verification")).toBeTruthy();
    expect(screen.getByText("Payment verified")).toBeTruthy();
  });
});

describe("Phase 7.4 — F. Bulk selection", () => {
  it("offers a checkbox for manual rows only", () => {
    render(
      <PaymentTable
        rows={[BASE_ROW, gatewayRow()]}
        selected={new Set()}
        activeId={null}
        onToggle={() => {}}
        onToggleAll={() => {}}
        onOpen={() => {}}
      />,
    );
    expect(
      screen.getByRole("checkbox", { name: /select payment for Manual Player/i }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("checkbox", { name: /select payment for Gateway Player/i }),
    ).toBeNull();
  });
});

describe("Phase 7.4 — G. Registration detail", () => {
  function registrationDetail(
    payment: Partial<RegistrationDetail["registration"]>,
  ): RegistrationDetail {
    return {
      registration: {
        id: "reg-1",
        organization_id: "org-1",
        form_id: "form-1",
        form_version: 1,
        tournament_id: "tour-1",
        event_id: null,
        status: "payment_pending",
        source: "public",
        sequence: 1,
        registration_number: "CM-002",
        full_name: "Gateway Player",
        normalized_name: "gateway player",
        email: "player@example.test",
        phone: null,
        dob: null,
        rating: null,
        federation: null,
        external_id: null,
        answers: {},
        player_id: null,
        tournament_player_id: null,
        reviewed_by: null,
        reviewed_at: null,
        review_note: null,
        public_token: "tok",
        submitted_at: "2026-01-02T10:00:00.000Z",
        created_at: "2026-01-02T10:00:00.000Z",
        updated_at: "2026-01-02T10:00:00.000Z",
        edit_count: 0,
        payment_status: "approved",
        payment_method: "gateway",
        payment_provider: "cashfree",
        payment_amount: 200,
        payment_currency: "INR",
        ...payment,
      } as RegistrationDetail["registration"],
      fields: [],
      timeline: [],
      duplicate: null,
      waitlistPosition: null,
      isPromotionCandidate: false,
      capacity: {
        capacity: null,
        confirmed: 0,
        remaining: null,
        waitlisted: 0,
        full: false,
        waitlistEnabled: true,
      } as RegistrationDetail["capacity"],
      club: null,
    };
  }

  function renderDetail(detail: RegistrationDetail) {
    return render(
      <RegistrationDetailPanel
        open
        detail={detail}
        loading={false}
        pending={false}
        onOpenChange={() => {}}
        onAction={() => {}}
        onSaveAnswers={() => {}}
      />,
    );
  }

  it("shows a method-aware payment line for a gateway payment", () => {
    renderDetail(registrationDetail({}));
    const section = screen.getByText("Payment").closest("section") as HTMLElement;
    expect(within(section).getByText(/Paid via Cashfree/)).toBeTruthy();
    expect(within(section).getByText(/₹/)).toBeTruthy();
  });

  it("keeps registration status separate from payment status", () => {
    renderDetail(
      registrationDetail({
        payment_status: "pending_verification",
        payment_method: "upi_qr",
        payment_provider: "manual",
      }),
    );
    const section = screen.getByText("Payment").closest("section") as HTMLElement;
    expect(within(section).getByText(/Awaiting verification/)).toBeTruthy();
    expect(within(section).getByText(/UPI \/ QR/)).toBeTruthy();
    expect(within(section).queryByText(/payment_pending/)).toBeNull();
  });
});

describe("Phase 7.4 — H. Timeline", () => {
  const events = [
    {
      id: "e0",
      event_type: "payment_submitted",
      from_status: null,
      to_status: null,
      actor_name: null,
      note: null,
      created_at: "2026-01-02T10:00:00.000Z",
    },
    {
      id: "e1",
      event_type: "gateway_intent",
      from_status: null,
      to_status: null,
      actor_name: null,
      note: null,
      created_at: "2026-01-02T10:01:00.000Z",
    },
    {
      id: "e2",
      event_type: "gateway_webhook",
      from_status: "submitted",
      to_status: "approved",
      actor_name: null,
      note: null,
      created_at: "2026-01-02T10:04:00.000Z",
    },
  ];

  it("renders human-readable gateway labels", () => {
    renderPanel(detailFor(gatewayRow(), events));
    expect(screen.getByText("Payment initiated")).toBeTruthy();
    expect(screen.getByText("Cashfree order created")).toBeTruthy();
    expect(screen.getByText("Payment confirmed")).toBeTruthy();
  });

  it("leaves the manual timeline unchanged", () => {
    renderPanel(
      detailFor(BASE_ROW, [
        {
          id: "e0",
          event_type: "payment_submitted",
          from_status: null,
          to_status: null,
          actor_name: null,
          note: null,
          created_at: "2026-01-02T10:00:00.000Z",
        },
        {
          id: "e1",
          event_type: "payment_approved",
          from_status: "pending_verification",
          to_status: "approved",
          actor_name: null,
          note: null,
          created_at: "2026-01-02T10:04:00.000Z",
        },
      ]),
    );
    expect(screen.getByText("Payment submitted")).toBeTruthy();
    expect(screen.getByText("Payment approved")).toBeTruthy();
  });
});
