export interface CouponConfiguration {
  coupon_enabled: boolean;
  coupon_code: string | null;
  coupon_discount: number | string | null;
}

export interface RegistrationCouponApplication {
  code: string;
  entryFee: number;
  discount: number;
  payable: number;
  currency: string;
}

export const INVALID_REGISTRATION_COUPON_MESSAGE =
  "This coupon code is not valid for this registration. Check the code and try again.";

function toMinorUnits(value: number): number | null {
  if (!Number.isFinite(value) || value < 0) return null;
  const minorUnits = Math.round(value * 100);
  return Number.isSafeInteger(minorUnits) ? minorUnits : null;
}

/** Recomputes the displayed payable amount from saved form settings and a trusted fee. */
export function calculateRegistrationCoupon(input: {
  enteredCode: string;
  configuration: CouponConfiguration;
  entryFee: number;
  currency: string;
}): RegistrationCouponApplication | null {
  const enteredCode = input.enteredCode.trim();
  const configuredCode = input.configuration.coupon_code?.trim() ?? "";
  const entryFeeMinor = toMinorUnits(input.entryFee);
  const discountAmount = Number(input.configuration.coupon_discount);
  const discountMinor = toMinorUnits(discountAmount);

  if (
    !input.configuration.coupon_enabled ||
    enteredCode.length === 0 ||
    configuredCode.length === 0 ||
    enteredCode.toUpperCase() !== configuredCode.toUpperCase() ||
    entryFeeMinor === null ||
    entryFeeMinor <= 0 ||
    discountMinor === null ||
    discountMinor <= 0 ||
    discountMinor >= entryFeeMinor
  ) {
    return null;
  }

  const payableMinor = entryFeeMinor - discountMinor;
  if (payableMinor <= 0) return null;

  return {
    code: enteredCode,
    entryFee: entryFeeMinor / 100,
    discount: discountMinor / 100,
    payable: payableMinor / 100,
    currency: input.currency.trim() || "INR",
  };
}
