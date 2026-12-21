// Phase 9.2 — PayU checkout initiation server function. Thin wrapper: every
// server-only module is imported inside the handler.

import { createServerFn } from "@tanstack/react-start";

import { formatPaymentAmount } from "@/lib/payment";
import { gatewayCheckoutInputSchema } from "./payment.schema";

export type PayuCheckoutStart =
  | {
      ok: true;
      mode: "test" | "live";
      txnid: string;
      formattedAmount: string;
      attempt: number;
      reused: boolean;
      alreadyPaid: boolean;
      /**
       * The current attempt was already handed to PayU and is not settled yet.
       * No form is returned; the registrant should approve in their UPI app
       * and check again. Never a reason to open a second checkout.
       */
      inProgress: boolean;
      /** Form target and fields for the PayU hosted checkout. Never contains the salt. */
      actionUrl: string | null;
      fields: Record<string, string> | null;
    }
  | { ok: false; reason: string; message: string };

export const startPayuCheckout = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => gatewayCheckoutInputSchema.parse(data))
  .handler(async ({ data }): Promise<PayuCheckoutStart> => {
    const [{ getSupabaseAdmin }, checkout] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./payuCheckout.server"),
    ]);
    let supabase;
    try {
      supabase = getSupabaseAdmin();
    } catch {
      return {
        ok: false,
        reason: "not_configured",
        message: "Online payment is not available right now. Please contact the organizer.",
      };
    }
    try {
      const outcome = await checkout.startPayuCheckout(
        data.registrationToken,
        checkout.createPayuCheckoutDeps(supabase),
        0,
        data.couponCode,
      );
      return {
        ok: true,
        mode: outcome.mode,
        txnid: outcome.txnid,
        formattedAmount: formatPaymentAmount(outcome.amount, outcome.currency),
        attempt: outcome.attempt,
        reused: outcome.reused,
        alreadyPaid: outcome.alreadyPaid,
        inProgress: outcome.inProgress,
        actionUrl: outcome.checkout?.actionUrl ?? null,
        fields: outcome.checkout ? { ...outcome.checkout.fields } : null,
      };
    } catch (error) {
      return { ok: false, ...checkout.toPayuCheckoutFailure(error) };
    }
  });
