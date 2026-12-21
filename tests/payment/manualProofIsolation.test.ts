// Phase 6.3 P0 #1 — manual proof isolation, and P0 #2 — the Cashfree return
// state. No network, no Supabase, no Cashfree API call: the pure rules are
// asserted directly and the anonymous SQL guard is asserted against the
// migration source that ships to the database.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  PAYMENT_MANUAL_NOT_ALLOWED,
  checkoutCtaLabel,
  isManualProofAllowed,
  isReturningFromGateway,
  resolveCheckoutState,
} from "@/lib/payment";
import type { CheckoutStateInput } from "@/lib/payment";

const MIGRATION = readFileSync(
  "db/migrations/20260853000000_block_manual_proof_for_gateway.sql",
  "utf8",
);
const SERVER_FN = readFileSync("src/services/payment/publicPayment.functions.ts", "utf8");
const PAYMENT_STEP = readFileSync("src/components/registration/public/PaymentStep.tsx", "utf8");

describe("manual proof isolation (P0 #1)", () => {
  it("accepts manual proof for qr_upi and the other manual methods", () => {
    expect(isManualProofAllowed("upi_qr")).toBe(true);
    expect(isManualProofAllowed("bank_transfer")).toBe(true);
    expect(isManualProofAllowed("upi_intent")).toBe(true);
  });

  it("rejects manual proof for a gateway (Cashfree) tournament", () => {
    expect(isManualProofAllowed("gateway")).toBe(false);
    expect(isManualProofAllowed(null)).toBe(false);
  });

  it("raises PAYMENT_MANUAL_NOT_ALLOWED in SQL before any write", () => {
    const guard = MIGRATION.indexOf(`raise exception '${PAYMENT_MANUAL_NOT_ALLOWED}'`);
    expect(guard).toBeGreaterThan(-1);
    // The guard must sit after the payment-method lookup…
    expect(guard).toBeGreaterThan(MIGRATION.indexOf("PAYMENT_NOT_CONFIGURED"));
    // …and before the proof insert, the registration update and the audit event,
    // so a rejected Cashfree proof changes no payment status and creates no
    // verification submission.
    expect(guard).toBeLessThan(MIGRATION.indexOf("insert into public.registration_payments"));
    expect(guard).toBeLessThan(MIGRATION.indexOf("update public.registrations"));
    expect(guard).toBeLessThan(MIGRATION.indexOf("insert into public.registration_events"));
  });

  it("keeps the manual qr_upi write path intact in the same function", () => {
    expect(MIGRATION).toContain("public_submit_payment_proof");
    expect(MIGRATION).toContain("payment_proof_path_allowed");
    expect(MIGRATION).toContain("next_status := 'pending_verification'");
    expect(MIGRATION).toContain("screenshot_uploaded_at");
    expect(MIGRATION).toContain("'payment_submitted'");
  });

  it("pre-flights the same rejection in the server function before the RPC", () => {
    const guard = SERVER_FN.indexOf("isManualProofAllowed(context.requirement.method)");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(SERVER_FN.indexOf('supabase.rpc("public_submit_payment_proof"'));
  });
});

function state(overrides: Partial<CheckoutStateInput> = {}) {
  return resolveCheckoutState({
    paymentStatus: null,
    registrationConfirmed: false,
    starting: false,
    checkoutOpened: false,
    returned: false,
    enabled: true,
    ...overrides,
  });
}

describe("Cashfree return state (P0 #2)", () => {
  it("shows the Pay CTA on a normal first-time entry", () => {
    const first = state();
    expect(first.phase).toBe("idle");
    expect(first.canPay).toBe(true);
    expect(checkoutCtaLabel(first, "₹500.00")).toBe("Pay ₹500.00");
    expect(isReturningFromGateway({ paymentSearchParam: null, paymentStatus: null })).toBe(false);
  });

  it("treats the provider return marker as a returning payer", () => {
    expect(isReturningFromGateway({ paymentSearchParam: "cashfree" })).toBe(true);
  });

  it("treats an existing undecided gateway payment as a returning payer", () => {
    expect(isReturningFromGateway({ paymentStatus: "submitted" })).toBe(true);
    expect(isReturningFromGateway({ paymentStatus: "pending_verification" })).toBe(true);
  });

  it("renders a confirmation/waiting state instead of a fresh Pay CTA", () => {
    const returned = state({ returned: true, paymentStatus: "submitted" });
    expect(returned.phase).toBe("awaiting_confirmation");
    expect(returned.canPay).toBe(false);
    expect(returned.isRetry).toBe(false);
    expect(returned.title).toBe("Confirming your payment");
  });

  it("does not start a new payment intent while returning — it polls instead", () => {
    const returned = state({ returned: true });
    expect(returned.shouldPoll).toBe(true);
    expect(returned.canPay).toBe(false);
    expect(returned.busy).toBe(true);
  });

  it("reaches the paid state once the server confirms the payment", () => {
    const paid = state({ returned: true, paymentStatus: "approved" });
    expect(paid.phase).toBe("paid");
    expect(paid.canPay).toBe(false);
    expect(paid.shouldPoll).toBe(false);
  });

  it("exposes retry once reconciliation reports a failed payment", () => {
    const failed = state({ returned: true, paymentStatus: "rejected" });
    expect(failed.phase).toBe("failed");
    expect(failed.canPay).toBe(true);
    expect(failed.isRetry).toBe(true);
    expect(checkoutCtaLabel(failed, "₹500.00")).toBe("Retry payment ₹500.00");
  });

  it("passes the returned state from PaymentStep into the checkout panel", () => {
    expect(PAYMENT_STEP).toContain("returned={returnedFromGateway}");
  });
});
