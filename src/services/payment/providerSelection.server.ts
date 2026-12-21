// Resolves the server-only provider selection gates into plain booleans.
// Reuses the single Cashfree sandbox gate and the single PayU test gate; the
// browser only ever receives these booleans, never credentials.

import { resolveCashfreeCheckoutGate } from "@/lib/payment/cashfree/enablement";
import { resolvePayuCheckoutGate } from "@/lib/payment/payu/enablement";
import type { PaymentProviderSelectionContext } from "@/lib/payment/selection";

export function resolveProviderSelectionContext(
  env: Record<string, string | undefined> = process.env,
): PaymentProviderSelectionContext {
  return {
    cashfreeSandboxCheckout: resolveCashfreeCheckoutGate(env as never).enabled,
    payuTestCheckout: resolvePayuCheckoutGate(env as never).enabled,
  };
}
