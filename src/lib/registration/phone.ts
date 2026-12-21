// Registration phone field: Indian mobile numbers with a fixed +91 prefix.
//
// The renderer shows "+91" as a fixed prefix and stores only the 10-digit
// national number, but registrants still paste every human format
// ("+91 922…", "91 922…", "91922…", "0922…"). This module is the one place
// where such input becomes the stored value, and where the stored value is
// validated. The engine validator in `fieldRegistry.ts` uses the same rule,
// so client and server agree.

/** Indian mobile numbers are 10 digits and start with 6-9. */
export const INDIAN_MOBILE = /^[6-9]\d{9}$/;

export const INDIA_CALLING_CODE = "91";

export const PHONE_VALIDATION_MESSAGE = "Enter a valid 10-digit mobile number";

/** Sample shown while the field is empty: exactly the 10 digits to type. */
export const PHONE_PLACEHOLDER = "90000 00000";

/**
 * Placeholders saved before the fixed "+91" chip existed still carry the
 * country code ("+91 90000 00000"). The chip now supplies it, so the sample
 * keeps only what the registrant types — always 10 digits, never a "+".
 */
export function registrationPhonePlaceholder(configured?: string | null): string {
  const raw = (configured ?? "").trim();
  if (!raw) return PHONE_PLACEHOLDER;
  // Drop an international prefix group ("+", "00", a trunk "0", then a "91"
  // that is followed by a separator — so a glued digit sample like
  // "9123456789" is left alone).
  const withoutCode = raw
    .replace(/^(?:\+|00|0)[\s.-]*/i, "")
    .replace(/^91[\s.-]+/i, "")
    .trim();
  return withoutCode.replace(/\D/g, "").length >= 7 ? withoutCode : PHONE_PLACEHOLDER;
}

/**
 * Normalizes whatever a registrant typed or pasted into the 10-digit national
 * number stored as the answer (the "+91" prefix is presentation only):
 *
 *   9221234567        -> 9221234567
 *   +91 92212 34567   -> 9221234567
 *   91 9221234567     -> 9221234567
 *   919221234567      -> 9221234567   (never double-prefixed)
 *   09221234567       -> 9221234567   (national trunk prefix)
 *
 * Anything beyond 10 digits after prefix stripping is truncated, so an
 * over-long paste still lands on a valid prefix of itself.
 */
export function normalizeRegistrationPhoneInput(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length > 10 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length > 10 && digits.startsWith(INDIA_CALLING_CODE)) digits = digits.slice(2);
  return digits.slice(0, 10);
}

/** True when a stored answer is a complete, valid Indian mobile number. */
export function isValidRegistrationPhone(value: string): boolean {
  return INDIAN_MOBILE.test(value);
}
