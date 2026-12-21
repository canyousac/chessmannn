// Phase 4 regression fix — resumable public registration.
//
// A refresh must never send a registrant back to step 1, because that invites a
// duplicate registration. After a successful submission we persist a small,
// non-PII-free-form snapshot in localStorage keyed by the form token, and the
// public route rehydrates from it after mount.
//
// This owns no workflow: it only remembers where the registrant already got to.

import type { RegistrationAnswers } from "@/lib/registration/validation";
import type { PublicPaymentReceipt } from "@/services/payment/payment.types";
import type { PublicRegistrationReceipt } from "@/services/registration/publicRegistration.types";

const PREFIX = "blitzing.registration.resume.";
/** Registrations are resumable for a week; after that the link starts fresh. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type ResumableStep = "Payment" | "Confirmation";

export interface RegistrationResumeSnapshot {
  /** The receipt returned by the original submission. */
  receipt: PublicRegistrationReceipt;
  /** The payment receipt, once proof was submitted. */
  paymentReceipt: PublicPaymentReceipt | null;
  step: ResumableStep;
  answers: RegistrationAnswers;
  savedAt: number;
}

function key(formToken: string): string {
  return `${PREFIX}${formToken}`;
}

function available(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadRegistrationResume(formToken: string): RegistrationResumeSnapshot | null {
  if (!available()) return null;
  try {
    const raw = window.localStorage.getItem(key(formToken));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RegistrationResumeSnapshot>;
    if (
      typeof parsed?.receipt?.registrationToken !== "string" ||
      typeof parsed.receipt?.reference !== "string" ||
      (parsed.step !== "Payment" && parsed.step !== "Confirmation") ||
      typeof parsed.savedAt !== "number"
    ) {
      return null;
    }
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) {
      clearRegistrationResume(formToken);
      return null;
    }
    return {
      receipt: parsed.receipt,
      paymentReceipt: parsed.paymentReceipt ?? null,
      step: parsed.step,
      answers: (parsed.answers ?? {}) as RegistrationAnswers,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function saveRegistrationResume(
  formToken: string,
  snapshot: Omit<RegistrationResumeSnapshot, "savedAt">,
): void {
  if (!available()) return;
  try {
    window.localStorage.setItem(
      key(formToken),
      JSON.stringify({ ...snapshot, savedAt: Date.now() }),
    );
  } catch {
    // Storage full or blocked: resuming is a convenience, never a requirement.
  }
}

export function clearRegistrationResume(formToken: string): void {
  if (!available()) return;
  try {
    window.localStorage.removeItem(key(formToken));
  } catch {
    // ignore
  }
}
