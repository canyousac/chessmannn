// @vitest-environment jsdom
// Phase 5 — the two-step public registration input experience.
//
// These cover the UI contract only: the engine, server functions, payment
// architecture and confirmation flow are unchanged and covered elsewhere.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlayerDetailsStep } from "@/components/registration/public/PlayerDetailsStep";
import { PaymentStep } from "@/components/registration/public/PaymentStep";
import { RegistrationStepIndicator } from "@/components/registration/public/RegistrationStepIndicator";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import type { RegistrationFieldDescriptor } from "@/lib/registration/fieldTypes";
import type { RegistrationAnswers } from "@/lib/registration/validation";
import type { PublicPaymentContext } from "@/services/payment/payment.types";
import type { PublicRegistrationView } from "@/services/registration/publicRegistration.types";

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

const DESCRIPTORS: RegistrationFieldDescriptor[] = [
  { key: "full_name", label: "Full name", type: "text", required: true },
  { key: "email", label: "Email", type: "email", required: true },
  { key: "phone", label: "Phone", type: "phone", required: true },
  { key: "college", label: "College name", type: "text", required: false },
];

const FIELDS = normalizeFields(DESCRIPTORS);

afterEach(() => cleanup());

function view(overrides: Partial<PublicRegistrationView> = {}): PublicRegistrationView {
  return {
    form: {
      id: "form-1",
      name: "Spring Open",
      description: null,
      status: "published",
      version: 1,
      opens_at: null,
      closes_at: null,
      capacity: null,
      waitlist_enabled: false,
      confirmation_message: null,
      venue: null,
      entry_fee: null,
      contact_name: null,
      contact_email: null,
      rules: null,
    },
    fields: DESCRIPTORS,
    organization: { name: "Gambit Club" },
    tournament: {
      name: "Spring Open",
      slug: "spring-open",
      status: "registration",
      is_public: true,
    },
    event: null,
    counts: { approved: 0, pending: 0, waitlisted: 0 },
    availability: {
      isUnlimited: true,
      isFull: false,
      availableSeats: null,
      waitlisted: 0,
      decision: "accept",
      reason: "",
    },
    acceptingSubmissions: true,
    closedReason: null,
    ...overrides,
  };
}

function renderStepOne(answers: RegistrationAnswers, onNext = vi.fn(), locked = false) {
  const onChange = vi.fn();
  render(
    <PlayerDetailsStep
      view={view()}
      fields={FIELDS}
      answers={answers}
      onChange={onChange}
      onNext={onNext}
      submitting={false}
      locked={locked}
      honeypot=""
      onHoneypotChange={vi.fn()}
    />,
  );
  return { onChange, onNext };
}

const COMPLETE: RegistrationAnswers = {
  full_name: "Ada Lovelace",
  email: "ada@example.com",
  phone: "9876543210",
};

function paymentContext(overrides: Partial<PublicPaymentContext> = {}): PublicPaymentContext {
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
    allowPayLater: false,
    uploadPrefix: "org-1/token-1",
    proofBucket: "payment-proofs",
    qrBucket: "payment-qr",
    ...overrides,
  } as PublicPaymentContext;
}

describe("two-step registration — step indicator", () => {
  it("renders two labelled steps", () => {
    render(<RegistrationStepIndicator current={0} />);
    const segments = screen.getAllByRole("listitem");
    expect(segments.length).toBe(2);
    expect(screen.getByText("Player Details")).toBeTruthy();
    expect(screen.getByText("Payment")).toBeTruthy();
  });

  it("marks step 1 active and step 2 pending", () => {
    render(<RegistrationStepIndicator current={0} />);
    const segments = screen.getAllByRole("listitem");
    expect(segments[0].getAttribute("aria-current")).toBe("step");
    expect(segments[1].getAttribute("aria-current")).toBeNull();
  });

  it("marks step 1 complete once step 2 is active", () => {
    render(<RegistrationStepIndicator current={1} />);
    const segments = screen.getAllByRole("listitem");
    expect(segments[1].getAttribute("aria-current")).toBe("step");
    expect(segments[0].getAttribute("aria-current")).toBeNull();
  });
});

describe("two-step registration — step 1", () => {
  it("disables Next until the configured requirements are satisfied", () => {
    renderStepOne({});
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("enables Next and advances when the answers are valid", () => {
    const onNext = vi.fn();
    renderStepOne(COMPLETE, onNext);
    const next = screen.getByRole("button", { name: "Next" });
    expect((next as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(next);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("shows an inline error for an invalid email once the field is touched", () => {
    render(
      <PlayerDetailsStep
        view={view()}
        fields={FIELDS}
        answers={{ ...COMPLETE, email: "not-an-email" }}
        onChange={vi.fn()}
        onNext={vi.fn()}
        submitting={false}
        locked={false}
        honeypot=""
        onHoneypotChange={vi.fn()}
      />,
    );
    // Next stays disabled…
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    // …and the field shows an inline error once it is touched.
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "still-bad" } });
    expect(document.querySelector('[id$="-error"]')).not.toBeNull();
  });

  it("keeps entered values when returning from step 2 and never resubmits", () => {
    const onNext = vi.fn();
    renderStepOne(COMPLETE, onNext, true);
    // Values are still rendered…
    expect(screen.getByDisplayValue("Ada Lovelace")).toBeTruthy();
    // …and read-only, because the registration already exists.
    expect((screen.getByDisplayValue("Ada Lovelace") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("does not allow submitting when registration is closed", () => {
    render(
      <PlayerDetailsStep
        view={view({ acceptingSubmissions: false })}
        fields={FIELDS}
        answers={COMPLETE}
        onChange={vi.fn()}
        onNext={vi.fn()}
        submitting={false}
        locked={false}
        honeypot=""
        onHoneypotChange={vi.fn()}
      />,
    );
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("two-step registration — step 2", () => {
  it("shows the tournament's configured amount and payment details", () => {
    render(
      <PaymentStep
        context={paymentContext()}
        submitting={false}
        error={null}
        onSubmit={vi.fn()}
        onSkip={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(screen.getAllByText("₹500.00").length).toBeGreaterThan(0);
    expect(screen.getByText("gambit@upi")).toBeTruthy();
    // No hardcoded reference-application values.
    expect(screen.queryByText(/Paper Presentation/i)).toBeNull();
    expect(screen.queryByText(/9618472/)).toBeNull();
  });

  it("hides payment fields for a free tournament", () => {
    render(
      <PaymentStep
        context={paymentContext({
          requirement: {
            ...paymentContext().requirement,
            required: false,
            reason: "No entry fee is configured.",
          },
        })}
        submitting={false}
        error={null}
        onSubmit={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    expect(screen.getByText("No payment required")).toBeTruthy();
    expect(screen.queryByLabelText(/transaction/i)).toBeNull();
  });

  it("offers Back navigation to step 1", () => {
    const onBack = vi.fn();
    render(
      <PaymentStep
        context={paymentContext()}
        submitting={false}
        error={null}
        onSubmit={vi.fn()}
        onSkip={vi.fn()}
        onBack={onBack}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("surfaces a payment failure message", () => {
    render(
      <PaymentStep
        context={paymentContext()}
        submitting={false}
        error="Payment could not be recorded"
        onSubmit={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    expect(screen.getAllByText("Payment could not be recorded").length).toBeGreaterThan(0);
  });

  it("shows the entry fee summary with the server-resolved total", () => {
    render(
      <PaymentStep
        context={paymentContext()}
        submitting={false}
        error={null}
        onSubmit={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    expect(screen.getByText("Order summary")).toBeTruthy();
    expect(screen.getByText("Total due")).toBeTruthy();
    expect(screen.getByText("Transaction ID (optional)")).toBeTruthy();
    expect(screen.getByText("Notes (optional)")).toBeTruthy();
  });

  it("prevents double submission while a payment is in flight", () => {
    render(
      <PaymentStep
        context={paymentContext()}
        submitting={true}
        error={null}
        onSubmit={vi.fn()}
        onSkip={vi.fn()}
      />,
    );
    const submit = screen.getByRole("button", { name: /submitting payment/i }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
  });
});
