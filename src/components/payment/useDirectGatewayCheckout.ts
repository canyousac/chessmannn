// Sends a registrant straight to the hosted checkout (PayU form POST or the
// Cashfree SDK) with no intermediate "pay" screen. Amount, hash and session are
// still built server-side; settlement stays with the webhook / server verify.

import { useCallback, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { openCashfreeCheckout } from "@/components/payment/cashfree-sdk";
import { submitPayuForm } from "@/components/payment/PayuCheckoutPanel";
import { PAYU_ALREADY_PAID_MESSAGE, PAYU_IN_PROGRESS_MESSAGE } from "@/lib/payment/gatewayMessages";
import { startCashfreeCheckout } from "@/services/payment/cashfreeCheckout.functions";
import { startPayuCheckout } from "@/services/payment/payuCheckout.functions";
import type { PublicPaymentContext } from "@/services/payment/payment.types";

/** True when this context can be handed straight to a hosted checkout. */
export function canDirectCheckout(context: PublicPaymentContext | null | undefined): boolean {
  if (!context) return false;
  const { requirement, gateway } = context;
  return (
    requirement.required &&
    requirement.ready &&
    requirement.method === "gateway" &&
    gateway.enabled &&
    context.payment?.status !== "approved"
  );
}

export function useDirectGatewayCheckout() {
  const startPayu = useServerFn(startPayuCheckout);
  const startCashfree = useServerFn(startCashfreeCheckout);
  const [redirecting, setRedirecting] = useState(false);
  /** Verified, non-error status to show instead of a generic failure. */
  const [notice, setNotice] = useState<string | null>(null);

  /** Resolves true once the browser is leaving for the provider; false on any failure. */
  const go = useCallback(
    async (
      context: PublicPaymentContext,
      registrationToken: string,
      couponCode?: string | null,
    ): Promise<boolean> => {
      setRedirecting(true);
      setNotice(null);
      try {
        if (context.gateway.provider === "payu") {
          const r = await startPayu({ data: { registrationToken, couponCode } });
          if (r.ok && r.alreadyPaid) {
            setNotice(PAYU_ALREADY_PAID_MESSAGE);
            if (typeof window !== "undefined") window.location.reload();
            throw new Error("paid");
          }
          if (r.ok && r.inProgress) {
            setNotice(PAYU_IN_PROGRESS_MESSAGE);
            throw new Error("in_progress");
          }
          if (!r.ok || !r.actionUrl || !r.fields) throw new Error("fallback");
          submitPayuForm(r.actionUrl, r.fields);
          return true;
        }
        const r = await startCashfree({ data: { registrationToken, couponCode } });
        if (!r.ok || r.alreadyPaid || !r.paymentSessionId) throw new Error("fallback");
        await openCashfreeCheckout(r.paymentSessionId, r.mode);
        return true;
      } catch {
        setRedirecting(false);
        return false;
      }
    },
    [startPayu, startCashfree],
  );

  return { go, redirecting, notice };
}
