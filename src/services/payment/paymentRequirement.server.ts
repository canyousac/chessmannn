// Server-only: "does this registration owe money?"
//
// Reuses the same read-only context RPC and the same engine
// (`resolvePaymentRequirement`) the public payment step uses, so the answer can
// never drift from what the registrant is actually shown.

import type { SupabaseClient } from "@supabase/supabase-js";

import { resolvePaymentRequirement, type PaymentProviderId } from "@/lib/payment";
import { toAmount } from "./payment.repo";

interface RawSettings {
  provider: PaymentProviderId | null;
  entry_fee: string | number;
  currency: string;
  custom_instructions: string | null;
  allow_free_registration: boolean;
}

/**
 * True when the registrant must complete a payment step. `required` depends on
 * the tournament settings alone (fee + provider), so the organizer's method
 * readiness is deliberately not consulted here.
 *
 * Any lookup failure resolves to `false`, which keeps the pre-existing
 * free-tournament behaviour as the safe default.
 */
export async function isPaymentRequiredForRegistration(
  supabase: SupabaseClient,
  registrationToken: string,
): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("public_payment_context", {
      _registration_token: registrationToken,
    });
    if (error || !data) return false;
    const settings = (data as unknown as { settings: RawSettings | null }).settings;

    return resolvePaymentRequirement({
      settings: settings
        ? {
            provider: settings.provider,
            entryFee: toAmount(settings.entry_fee),
            currency: settings.currency,
            customInstructions: settings.custom_instructions,
            allowFreeRegistration: settings.allow_free_registration,
          }
        : null,
      method: null,
    }).required;
  } catch {
    return false;
  }
}
