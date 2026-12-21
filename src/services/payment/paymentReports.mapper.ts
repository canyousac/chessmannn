// Phase 3.6 — row → aggregate mapping for the payment report RPC.
//
// Kept out of `paymentReports.functions.ts` on purpose: a file that declares
// server functions must stay a thin wrapper, because the server-function build
// step strips everything except the handlers.

import {
  EMPTY_TURNAROUND,
  type PaymentAggregate,
  type PaymentStatus,
  type PaymentTrendPoint,
  type PaymentTurnaround,
} from "@/lib/payment";

import { toAmount } from "./payment.repo";

/** Raw jsonb from `organizer_payment_report`, before normalisation. */
export interface RawPaymentReportPayload {
  entry_fee?: string | number | null;
  currency?: string | null;
  total?: number | null;
  status_counts?: Partial<Record<PaymentStatus, number>>;
  amount_by_status?: Partial<Record<PaymentStatus, string | number>>;
  reupload_requested?: number | null;
  decided?: number | null;
  turnaround?: Partial<Record<keyof PaymentTurnaround, string | number | null>>;
  trend?: readonly {
    date: string;
    submitted?: number;
    approved?: number;
    rejected?: number;
    amount?: string | number;
  }[];
}

/** Postgres `numeric` arrives as a string over PostgREST; `null` stays `null`. */
export function toNullableNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function toAmountMap(
  source: Partial<Record<PaymentStatus, string | number>> | undefined,
): Partial<Record<PaymentStatus, number>> {
  const result: Partial<Record<PaymentStatus, number>> = {};
  for (const [key, value] of Object.entries(source ?? {})) {
    result[key as PaymentStatus] = toAmount(value);
  }
  return result;
}

function toTurnaround(source: RawPaymentReportPayload["turnaround"]): PaymentTurnaround {
  if (!source) return EMPTY_TURNAROUND;
  return {
    average: toNullableNumber(source.average),
    median: toNullableNumber(source.median),
    fastest: toNullableNumber(source.fastest),
    slowest: toNullableNumber(source.slowest),
  };
}

function toTrend(source: RawPaymentReportPayload["trend"]): readonly PaymentTrendPoint[] {
  return (source ?? []).map((point) => ({
    date: point.date,
    submitted: point.submitted ?? 0,
    approved: point.approved ?? 0,
    rejected: point.rejected ?? 0,
    amount: toAmount(point.amount),
  }));
}

/** Normalises the RPC payload into the aggregate the pure engine consumes. */
export function toPaymentAggregate(raw: RawPaymentReportPayload): PaymentAggregate {
  return {
    entryFee: toAmount(raw.entry_fee),
    currency: raw.currency ?? "INR",
    total: raw.total ?? 0,
    statusCounts: raw.status_counts ?? {},
    amountByStatus: toAmountMap(raw.amount_by_status),
    reuploadRequested: raw.reupload_requested ?? 0,
    decided: raw.decided ?? 0,
    turnaround: toTurnaround(raw.turnaround),
    trend: toTrend(raw.trend),
  };
}
