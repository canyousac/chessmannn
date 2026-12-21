// Cashfree Phase 5 — participant checkout server functions.
//
// Thin wrapper file BY DESIGN: imports, exported `createServerFn` declarations,
// nothing else. Every server-only module (service role client, Cashfree driver,
// orchestration) is imported INSIDE a `.handler()` so it can never enter a
// client bundle.
//
// The client supplies only the registration token. Amount, currency, provider,
// attempt number and order id are server-derived, and payment settlement is
// decided by the verified webhook / server-side provider re-verification — never
// by anything the browser says.

import { createServerFn } from "@tanstack/react-start";

import { formatPaymentAmount } from "@/lib/payment";
import { gatewayCheckoutInputSchema, registrationTokenSchema } from "./payment.schema";
import type { GatewayCheckoutStart, GatewayCheckoutState } from "./payment.types";

/** Anonymous, but rate-limited and gated: see the orchestration module. */
export const startCashfreeCheckout = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => gatewayCheckoutInputSchema.parse(data))
  .handler(async ({ data }): Promise<GatewayCheckoutStart> => {
    const [{ getSupabaseAdmin }, checkout] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./cashfreeCheckout.server"),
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
      const outcome = await checkout.startCashfreeCheckout(
        supabase,
        data.registrationToken,
        undefined,
        data.couponCode,
      );
      return {
        ok: true,
        paymentSessionId: outcome.paymentSessionId,
        providerOrderId: outcome.providerOrderId,
        mode: outcome.mode,
        amount: outcome.amount,
        currency: outcome.currency,
        formattedAmount: formatPaymentAmount(outcome.amount, outcome.currency),
        attempt: outcome.attempt,
        paymentStatus: outcome.paymentStatus,
        reused: outcome.reused,
        alreadyPaid: outcome.alreadyPaid,
      };
    } catch (error) {
      const { toCheckoutFailure } = await import("./cashfreeCheckout.server");
      return { ok: false, ...toCheckoutFailure(error) };
    }
  });

/**
 * Server-side verification of the current payment state. Safe to poll: it never
 * trusts the caller, and applying a terminal provider outcome is idempotent
 * through the `(provider, provider_event_id)` claim.
 */
export const syncCashfreeCheckout = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => registrationTokenSchema.parse(data))
  .handler(async ({ data }): Promise<GatewayCheckoutState> => {
    const [{ getSupabaseAdmin }, checkout] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./cashfreeCheckout.server"),
    ]);

    const empty: GatewayCheckoutState = {
      result: "unavailable",
      paymentStatus: null,
      registrationStatus: null,
      confirmed: false,
      failureReason: null,
      attempt: 1,
    };

    let supabase;
    try {
      supabase = getSupabaseAdmin();
    } catch {
      return { ...empty, result: "not_configured" };
    }

    try {
      const outcome = await checkout.syncCashfreeCheckout(supabase, data.registrationToken);
      return {
        result: outcome.result,
        paymentStatus: outcome.snapshot.paymentStatus,
        registrationStatus: outcome.snapshot.registrationStatus,
        confirmed:
          outcome.snapshot.registrationStatus === "approved" ||
          outcome.snapshot.registrationStatus === "checked_in",
        failureReason: outcome.snapshot.failureReason,
        attempt: outcome.snapshot.attempt,
      };
    } catch (error) {
      const { toCheckoutFailure } = await import("./cashfreeCheckout.server");
      return { ...empty, result: toCheckoutFailure(error).reason };
    }
  });
