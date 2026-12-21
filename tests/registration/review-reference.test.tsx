// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RegistrationReviewView } from "@/components/registration/review/RegistrationReviewView";
import { ReviewPaymentCard } from "@/components/registration/review/ReviewPaymentCard";
import { reviewActivity } from "@/components/registration/review/activity";
import type { RegistrationDetail } from "@/services/registration/registrationInbox.functions";
import type { PaymentReviewDetail } from "@/services/payment/paymentVerification.functions";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/components/common/ConfirmDialog", () => ({
  ConfirmDialog: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) =>
    open ? (
      <div role="dialog">
        <button onClick={onConfirm}>Confirm cancellation</button>
      </div>
    ) : null,
}));
vi.mock("@/components/payment/verification/DecisionDialog", () => ({ DecisionDialog: () => null }));
vi.mock("@/components/payment/verification/ProofViewer", () => ({
  ProofViewer: () => <div>Payment proof</div>,
}));
vi.mock("@/components/payment/verification/ReviewNotesPanel", () => ({
  ReviewNotesPanel: () => <div>Notes</div>,
}));

const detail = {
  registration: {
    id: "r1",
    full_name: "Mahesh Naik",
    status: "approved",
    registration_number: "REG-000187",
    sequence: 187,
    public_token: "token",
    submitted_at: "2026-10-10T10:00:00Z",
    email: "mahesh@example.com",
    phone: "+919876543210",
    rating: null,
    federation: null,
    tournament_id: "t1",
    tournament_player_id: null,
    payment_status: "approved",
  },
  timeline: [
    {
      id: "r-event",
      label: "Registration submitted",
      eventType: "submitted",
      detail: null,
      at: "2026-10-10T10:00:00Z",
    },
  ],
  club: null,
  fields: [],
} as unknown as RegistrationDetail;
const payment = {
  payment: {
    id: "p1",
    amount: 10,
    currency: "INR",
    status: "approved",
    method: "gateway",
    provider: "payu",
    isGateway: true,
    providerOrderId: "order-1",
    providerPaymentId: "pay-1",
    providerStatus: "captured",
    attemptCount: 1,
    failureReason: null,
    paidAt: null,
    verifiedAt: null,
  },
  timeline: [
    {
      id: "p-event",
      eventType: "gateway_webhook",
      label: "Webhook",
      detail: null,
      toStatus: "approved",
      at: "2026-10-10T10:01:00Z",
    },
  ],
} as unknown as PaymentReviewDetail;

afterEach(cleanup);
describe("reference review presentation", () => {
  it("shows each header/contact fact once and omits empty player fields", () => {
    render(
      <RegistrationReviewView
        detail={detail}
        confirmation={null}
        payment={payment}
        pending={false}
        paymentFirst={false}
        onAction={vi.fn()}
        onConfirm={vi.fn()}
        paymentSection={null}
        answersSection={null}
      />,
    );
    expect(screen.getAllByText("Mahesh Naik")).toHaveLength(1);
    expect(screen.getAllByText("REG-000187")).toHaveLength(1);
    expect(screen.getAllByText("mahesh@example.com")).toHaveLength(1);
    expect(screen.queryByText("Rating")).toBeNull();
    expect(screen.queryByText("Federation")).toBeNull();
    expect(screen.queryByText("Club")).toBeNull();
    expect(screen.getByRole("button", { name: "Move to waitlist" })).toBeTruthy();
    expect(screen.getByText("Next: tournament enrollment (pending)")).toBeTruthy();
    const labels = screen.getByRole("region", { name: "Activity" }).querySelectorAll("li b");
    expect(labels[0]?.textContent).toBe("Payment confirmed");
    expect(labels[1]?.textContent).toBe("Registration submitted");
  });
  it("keeps existing primary actions connected and disabled during writes", () => {
    const action = vi.fn();
    const props = {
      detail,
      confirmation: null,
      payment: null,
      pending: false,
      paymentFirst: false,
      onAction: action,
      onConfirm: vi.fn(),
      paymentSection: null,
      answersSection: null,
    };
    const { rerender } = render(<RegistrationReviewView {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Move to waitlist" }));
    expect(action).toHaveBeenCalledWith("waitlisted", false);
    rerender(<RegistrationReviewView {...props} pending />);
    expect(
      (screen.getByRole("button", { name: "Move to waitlist" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
  it("does not show pending enrollment for enrolled or cancelled registrations", () => {
    render(
      <RegistrationReviewView
        detail={{ ...detail, registration: { ...detail.registration, status: "cancelled" } }}
        confirmation={null}
        payment={null}
        pending={false}
        paymentFirst={false}
        onAction={vi.fn()}
        onConfirm={vi.fn()}
        paymentSection={null}
        answersSection={null}
      />,
    );
    expect(screen.queryByText("Next: tournament enrollment (pending)")).toBeNull();
  });
  it("keeps gateway metadata closed and never offers manual payment decisions", () => {
    render(
      <ReviewPaymentCard
        detail={payment}
        pending={false}
        decision={null}
        onDecisionChange={vi.fn()}
        onDecide={vi.fn()}
        onSaveReview={vi.fn()}
        refundSection={<div>Refund control</div>}
      />,
    );
    expect(screen.getByText("Gateway details").closest("details")?.open).toBe(false);
    fireEvent.click(screen.getByText("Gateway details"));
    expect(screen.queryByRole("button", { name: "Approve payment" })).toBeNull();
    expect(screen.queryByText("Payment proof")).toBeNull();
    expect(screen.getByText("Refund control")).toBeTruthy();
  });
  it("merges audit trails without modifying the original models", () => {
    const activity = reviewActivity(detail.timeline, payment);
    expect(activity.map((item) => item.id)).toEqual(["payment:p-event", "registration:r-event"]);
    expect(payment.timeline[0]?.label).toBe("Webhook");
    expect(detail.timeline).toHaveLength(1);
  });
});
