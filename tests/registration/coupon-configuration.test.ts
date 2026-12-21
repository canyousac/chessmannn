import { describe, expect, it } from "vitest";
import { validateCouponConfiguration } from "@/services/registration/registrationForms.schema";

describe("registration coupon configuration", () => {
  it("requires a non-empty code", () => {
    expect(
      validateCouponConfiguration(
        { coupon_enabled: true, coupon_code: "  ", coupon_discount: 50 },
        100,
      ),
    ).toBe("Coupon code is required");
  });

  it("requires a discount greater than zero", () => {
    expect(
      validateCouponConfiguration(
        { coupon_enabled: true, coupon_code: "WELCOME50", coupon_discount: 0 },
        100,
      ),
    ).toBe("Discount must be greater than zero");
  });

  it("requires the discount to be less than the entry fee", () => {
    expect(
      validateCouponConfiguration(
        { coupon_enabled: true, coupon_code: "WELCOME50", coupon_discount: 100 },
        100,
      ),
    ).toBe("Discount must be less than the entry fee");
  });

  it("accepts a fixed discount below the entry fee", () => {
    expect(
      validateCouponConfiguration(
        { coupon_enabled: true, coupon_code: "WELCOME50", coupon_discount: 50 },
        100,
      ),
    ).toBeNull();
  });
});
