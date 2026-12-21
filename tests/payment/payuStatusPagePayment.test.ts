// Status page → Complete payment → existing PayU checkout. Regression for
// event registrations whose form collects no email (payload_error before).
import { describe, expect, it, vi } from "vitest";

import { resolvePaymentOwner } from "@/lib/registration/paymentOwner";
import {
  resolvePayuPayerEmail,
  startPayuCheckout,
  type PayuCheckoutDeps,
} from "@/services/payment/payuCheckout.server";
import type { RegistrationPaymentGatewayRow } from "@/services/payment/payment.types";

const PAYMENT_ID = "cca18082-70b8-460b-87a1-2d81824468da";
const PARENT = "parenttoken0123456789";
const ENV = { PAYU_TEST_CHECKOUT: "true", PAYU_KEY: "k", PAYU_SALT: "SALT_X" };

function deps(
  over: Partial<PayuCheckoutDeps> = {},
  row: Partial<RegistrationPaymentGatewayRow> = {},
) {
  let current = {
    id: PAYMENT_ID,
    registration_id: "parent-reg",
    organization_id: "org",
    tournament_id: null,
    provider: "payu",
    status: "submitted",
    amount: "30",
    currency: "INR",
    provider_order_id: null,
    attempt_count: 1,
    ...row,
  } as unknown as RegistrationPaymentGatewayRow;
  const d: PayuCheckoutDeps = {
    env: ENV,
    baseUrl: "https://chessmanager.in/",
    prepareIntent: vi.fn(async () => ({
      action: "created" as const,
      payment_id: PAYMENT_ID,
      payment_status: "submitted" as const,
      provider_order_id: null,
      amount: "30",
      currency: "INR",
      attempt: 1,
      tournament_name: "Kingsman Event",
    })),
    loadPayment: vi.fn(async () => current),
    loadIdentity: vi.fn(async () => ({
      full_name: "Siva",
      email: "siva@example.com",
      phone: "9876543210",
      public_token: PARENT,
    })),
    assertAmount: vi.fn(async (p) => Number(p.amount)),
    claimTxn: vi.fn(async (_id, txnid) => {
      current = { ...current, provider_order_id: txnid };
      return true;
    }),
    recordEvent: vi.fn(async () => {}),
    ...over,
  };
  return d;
}

describe("status page Complete payment for an event tournament entry", () => {
  it("pays through the parent event registration token", () => {
    const owner = resolvePaymentOwner(
      {
        token: "child",
        registerPath: "/register/event/x",
        paymentStatus: null,
        paymentMethod: null,
      },
      {
        token: PARENT,
        registerPath: "/register/event/x",
        paymentStatus: "submitted",
        paymentMethod: "gateway",
      },
    );
    expect(owner).toMatchObject({ token: PARENT, inherited: true });
  });

  it("refuses checkout for a historical registration with no email, sending nothing to PayU", async () => {
    const d = deps({
      loadIdentity: vi.fn(async () => ({
        full_name: "Siva",
        email: null,
        phone: "9876543210",
        public_token: PARENT,
      })),
    });
    await expect(startPayuCheckout(PARENT, d)).rejects.toMatchObject({ reason: "missing_email" });
    expect(d.claimTxn).not.toHaveBeenCalled();
  });

  it("starts PayU checkout with the registrant's own validated email", async () => {
    const d = deps({
      loadIdentity: vi.fn(async () => ({
        full_name: "Asha",
        email: "asha@example.com",
        phone: null,
        public_token: PARENT,
      })),
    });
    const out = await startPayuCheckout(PARENT, d);
    expect(d.prepareIntent).toHaveBeenCalledWith(PARENT);
    expect(out.amount).toBe(30);
    expect(out.checkout?.fields["email"]).toBe("asha@example.com");
    expect(out.checkout?.fields["surl"]).toBe(
      `https://chessmanager.in/api/public/payment/payu-return?t=${PARENT}`,
    );
    expect(JSON.stringify(out)).not.toContain("SALT_X");
  });

  it("reuses the pending attempt instead of creating another transaction", async () => {
    const d = deps({}, { provider_order_id: "CMcca1808270b8460b87a1A1" });
    const out = await startPayuCheckout(PARENT, d);
    expect(out.reused).toBe(true);
    expect(out.txnid).toBe("CMcca1808270b8460b87a1A1");
    expect(d.claimTxn).not.toHaveBeenCalled();
  });

  it("does not start a duplicate payment once paid", async () => {
    const d = deps({
      prepareIntent: vi.fn(async () => ({
        action: "already_paid" as const,
        payment_id: PAYMENT_ID,
        payment_status: "approved" as const,
        provider_order_id: "CMx",
        amount: "30",
        currency: "INR",
        attempt: 1,
      })),
    });
    const out = await startPayuCheckout(PARENT, d);
    expect(out.alreadyPaid).toBe(true);
    expect(out.checkout).toBeNull();
    expect(d.claimTxn).not.toHaveBeenCalled();
  });

  it("keeps a real registrant email untouched", () => {
    expect(resolvePayuPayerEmail(" a@b.co ")).toBe("a@b.co");
    expect(resolvePayuPayerEmail(null)).toBeNull();
    expect(resolvePayuPayerEmail("not-an-email")).toBeNull();
  });
});
