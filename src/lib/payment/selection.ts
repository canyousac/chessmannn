// Phase 5 unblocking — provider *selection* is not provider *availability*.
//
// The registry (`providers.ts`) describes what is generally available in
// production: `cashfree.available` stays FALSE there, permanently, until a real
// production enablement phase flips it. This module adds the one narrow,
// controlled exception Phase 5 needs: when the existing server-side Cashfree
// Sandbox checkout gate (`resolveCashfreeCheckoutGate`) is open, an organizer
// may select `cashfree` in tournament payment settings.
//
// Deliberately pure: no `process.env`, no imports of the gate itself, so this
// module is safe in the client bundle. The caller resolves the gate on the
// server and passes the boolean in. There is still exactly ONE Cashfree
// enablement mechanism.

import {
  getPaymentProvider,
  listAvailablePaymentProviders,
  PAYMENT_PROVIDER_IDS,
  type PaymentProviderEntry,
} from "./providers";
import type { PaymentProviderId } from "./types";

/** Providers unlocked only by a controlled gate, never by the registry. */
export const SANDBOX_GATED_PROVIDERS: readonly PaymentProviderId[] = Object.freeze([
  "cashfree",
  "payu",
]);

export interface PaymentProviderSelectionContext {
  /**
   * Result of the existing `resolveCashfreeCheckoutGate().enabled`, resolved
   * server-side. Sandbox-only by contract: the gate itself refuses production.
   */
  cashfreeSandboxCheckout?: boolean;
  /**
   * Phase 9.2 — result of `resolvePayuCheckoutGate().enabled`, resolved
   * server-side (`PAYU_TEST_CHECKOUT=true` AND test mode). Never live.
   */
  payuTestCheckout?: boolean;
}

/** True when the sandbox gate unlocks this otherwise-reserved provider. */
export function isSandboxGatedProvider(id: PaymentProviderId): boolean {
  return SANDBOX_GATED_PROVIDERS.includes(id);
}

/**
 * May an organizer select this provider for a tournament right now?
 * Registry-available providers (qr_upi) are unaffected by the gate.
 */
export function isPaymentProviderSelectable(
  id: PaymentProviderId,
  selection: PaymentProviderSelectionContext = {},
): boolean {
  if (getPaymentProvider(id).available) return true;
  if (id === "cashfree") return selection.cashfreeSandboxCheckout === true;
  if (id === "payu") return selection.payuTestCheckout === true;
  return false;
}

/** Providers offered in the organizer payment-settings UI. */
export function listSelectablePaymentProviders(
  selection: PaymentProviderSelectionContext = {},
): readonly PaymentProviderEntry[] {
  const gated = PAYMENT_PROVIDER_IDS.filter(
    (id) => !getPaymentProvider(id).available && isPaymentProviderSelectable(id, selection),
  ).map(getPaymentProvider);
  return Object.freeze([...listAvailablePaymentProviders(), ...gated]);
}
