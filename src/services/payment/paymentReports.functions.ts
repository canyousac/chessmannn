// Phase 3.6 — payment reports and analytics read path (ADR-0028 §7).
//
// One authenticated server round trip feeds every report table and every
// analytics widget. All counting, summing and bucketing happens inside
// `organizer_payment_report`; the browser receives an aggregate of fixed size,
// never payment rows. This holds at 10 payments and at 10,000.
//
// Authorization is RLS: the function is `security invoker`, so a caller sees a
// tournament's payments only if the existing organizer policies already let
// them read `registration_payments`. No privileged client is used here.

import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  buildPaymentAnalytics,
  buildPaymentReport,
  type PaymentAnalytics,
  type PaymentReport,
} from "@/lib/payment";

import { toPaymentAggregate, type RawPaymentReportPayload } from "./paymentReports.mapper";
import { paymentReportSchema } from "./paymentReports.schema";

export interface PaymentReportResult {
  report: PaymentReport;
  analytics: PaymentAnalytics;
  /** Echoed back so the UI can label the period it is actually showing. */
  days: number;
}

/**
 * Reports + analytics for one tournament's payments. Read-only: this function
 * never writes, never decides, and never touches registration status.
 */
export const getPaymentReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => paymentReportSchema.parse(data))
  .handler(async ({ data, context }): Promise<PaymentReportResult> => {
    const { data: payload, error } = await context.supabase.rpc("organizer_payment_report", {
      _tournament_id: data.tournament_id,
      _days: data.days,
    });
    if (error) throw new Error(error.message);

    const aggregate = toPaymentAggregate((payload ?? {}) as RawPaymentReportPayload);
    return {
      report: buildPaymentReport(aggregate, { days: data.days }),
      analytics: buildPaymentAnalytics(aggregate, { days: Math.min(data.days, 14) }),
      days: data.days,
    };
  });
