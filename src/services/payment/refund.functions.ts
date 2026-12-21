// Phase 8.4 — the organizer refund server functions.
//
// Thin wrappers only: authentication comes from `requireSupabaseAuth`, shape
// from the zod schemas, and every refund rule from the workflow module and the
// SQL functions it calls. No organizer UI exists yet; these are the endpoints a
// later phase will call.
//
// Authorization note: the middleware proves WHO is calling; the RPCs run as
// that user (security invoker + RLS) and additionally require organization
// admin. A caller from another organization is refused in the database, not
// here, so the endpoint cannot be tricked by a forged payload.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import {
  paymentRefundListSchema,
  refundReconcileSchema,
  requestRefundSchema,
} from "./refund.schema";

export const requestPaymentRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => requestRefundSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { executeRefund } = await import("./refund.server");
    return executeRefund(context.supabase, {
      paymentId: data.payment_id,
      amountMinor: data.amount_minor,
      currency: data.currency,
      reason: data.reason,
      internalNote: data.internal_note,
      idempotencyKey: data.idempotency_key ?? null,
    });
  });

export const listPaymentRefunds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => paymentRefundListSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { listRefundsForPayment } = await import("./refund.server");
    return listRefundsForPayment(context.supabase, data.payment_id);
  });

/** Phase 11 — reconcile a processing PayU refund against PayU's status API. */
export const reconcilePaymentRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => refundReconcileSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { reconcileRefund } = await import("./refund.server");
    return reconcileRefund(context.supabase, data.refund_id);
  });
