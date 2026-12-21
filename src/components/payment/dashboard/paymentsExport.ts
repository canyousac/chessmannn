// Payments dashboard — CSV export of the overview the organizer is looking at.
//
// Deterministic and client-side: it serialises the aggregate already on
// screen (totals, trend, methods, per-tournament and per-event totals) with
// the shared CSV escaper. No second fetch, no drift from what is displayed.

import { toCsv } from "@/lib/export/csv";
import type { PaymentsOverview } from "@/services/payment/paymentDashboard.functions";

export function paymentsOverviewToCsv(overview: PaymentsOverview): string {
  const sections: string[] = [];

  sections.push(
    toCsv(
      ["metric", "value"],
      [
        ["period_days", overview.range.days],
        ["period_from", overview.range.currentFrom],
        ["period_to", overview.range.currentTo],
        ["currency", overview.currency],
        ["total_collected", overview.totals.collected],
        ["successful_payments", overview.totals.paidCount],
        ["total_refunded", overview.totals.refunded],
        ["net_amount", overview.totals.net],
        ["pending_payments", overview.totals.pendingCount],
        ["failed_payments", overview.totals.failedCount],
      ],
    ),
  );

  sections.push(
    toCsv(
      ["date", "collected", "refunded"],
      overview.trend.map((point) => [point.date, point.collected, point.refunded]),
    ),
  );

  sections.push(
    toCsv(
      ["method", "amount", "count", "share"],
      overview.methods.map((method) => [method.label, method.amount, method.count, method.share]),
    ),
  );

  sections.push(
    toCsv(
      ["tournament", "amount", "payments", "refunds"],
      overview.tournaments.map((row) => [row.name, row.amount, row.count, row.refunds]),
    ),
  );

  sections.push(
    toCsv(
      ["event", "amount", "payments", "refunds"],
      overview.events.map((row) => [row.name, row.amount, row.count, row.refunds]),
    ),
  );

  return sections.join("\r\n\r\n");
}

/** Triggers a client-side download; returns the file name used. */
export function downloadPaymentsCsv(overview: PaymentsOverview): string {
  const csv = paymentsOverviewToCsv(overview);
  const fileName = `payments-overview-${overview.range.currentFrom}_${overview.range.currentTo}.csv`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return fileName;
}
