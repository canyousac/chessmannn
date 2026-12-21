import { describe, expect, it } from "vitest";

import { expectedGatewayPayableAmount } from "@/services/payment/cashfreeGateway.server";

function payment(overrides: Record<string, unknown> = {}) {
  return {
    id: "payment-1",
    registration_id: "registration-1",
    organization_id: "org-1",
    tournament_id: "tournament-1",
    provider: "payu",
    status: "submitted",
    amount: "250.00",
    currency: "INR",
    original_amount: "300.00",
    coupon_discount: "50.00",
    coupon_code: "SAVE50",
    ...overrides,
  } as never;
}

describe("gateway coupon amount verification", () => {
  it("accepts the saved payable amount after a fixed discount", () => {
    expect(expectedGatewayPayableAmount(payment())).toBe(250);
  });

  it("preserves legacy and no-coupon payment amounts", () => {
    expect(
      expectedGatewayPayableAmount(payment({ original_amount: null, coupon_discount: null })),
    ).toBe(250);
    expect(
      expectedGatewayPayableAmount(
        payment({
          amount: "300.00",
          original_amount: "300.00",
          coupon_discount: "0.00",
          coupon_code: null,
        }),
      ),
    ).toBe(300);
  });

  it("rejects a payment row whose payable amount was altered", () => {
    expect(() => expectedGatewayPayableAmount(payment({ amount: "251.00" }))).toThrow(
      "saved pricing",
    );
  });

  it("rejects invalid discount arithmetic", () => {
    expect(() =>
      expectedGatewayPayableAmount(payment({ coupon_discount: "300.00", amount: "0.00" })),
    ).toThrow("saved pricing");
  });
});
