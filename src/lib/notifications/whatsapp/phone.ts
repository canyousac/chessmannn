// WhatsApp campaign recipient phone normalization.
//
// The campaign recipient list is an organizer-uploaded file, so numbers arrive
// in every human format ("9391993975", "+91 9391993975", "91-9391993975").
// Meta's Cloud API needs a digits-only E.164 number, so this module is the one
// place where an uploaded value becomes the `to` field. Nothing else in the
// WhatsApp stack changes: the channel, client, dispatcher and templates are
// untouched.

/** Characters an organizer may harmlessly use around a number. */
const ALLOWED_INPUT = /^[+\d\s().\-\u2013\u2014]+$/;

/** Indian mobile numbers are 10 digits and start with 6-9. */
const INDIAN_MOBILE = /^[6-9]\d{9}$/;

/** India's country calling code, prepended to bare 10-digit mobile numbers. */
export const INDIA_COUNTRY_CODE = "91";

/**
 * Normalizes an uploaded recipient value to the digits-only international form
 * Meta expects, or returns null when the value cannot be a WhatsApp number.
 *
 *   9391993975       -> 919391993975
 *   +91 9391993975   -> 919391993975
 *   +91-9391993975   -> 919391993975
 *   91 9391993975    -> 919391993975
 *   919391993975     -> 919391993975   (never double-prefixed)
 */
export function normalizeCampaignPhoneNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (trimmed === "" || !ALLOWED_INPUT.test(trimmed)) return null;

  let digits = trimmed.replace(/\D/g, "");
  if (digits === "") return null;

  // National trunk prefix: 09391993975 -> 9391993975.
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  // 0091... -> 91...
  if (digits.length > 12 && digits.startsWith("00")) digits = digits.slice(2);

  // Already an Indian international number.
  if (digits.length === 12 && digits.startsWith(INDIA_COUNTRY_CODE)) {
    return INDIAN_MOBILE.test(digits.slice(2)) ? digits : null;
  }

  // Bare Indian mobile number: this feature treats it as Indian.
  if (digits.length === 10) {
    return INDIAN_MOBILE.test(digits) ? `${INDIA_COUNTRY_CODE}${digits}` : null;
  }

  // Any other country code, already international.
  if (digits.length >= 11 && digits.length <= 15) return digits;

  return null;
}

/** Display form for the validation UI: 919391993975 -> "+91 9391993975". */
export function formatCampaignPhoneForDisplay(normalized: string): string {
  if (normalized.length === 12 && normalized.startsWith(INDIA_COUNTRY_CODE)) {
    return `+${INDIA_COUNTRY_CODE} ${normalized.slice(2)}`;
  }
  return `+${normalized}`;
}

/**
 * Last line of defence before the WhatsAppCloudClient: the `to` field must be
 * digits only and plausibly international. Never logs message content.
 */
export function isMetaReadyRecipient(value: string): boolean {
  return /^\d{11,15}$/.test(value);
}
