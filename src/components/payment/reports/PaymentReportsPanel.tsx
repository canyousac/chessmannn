// Phase 3.6 — payment reports and analytics panel (ADR-0028 §7).
//
// One pre-aggregated server round trip feeds both the widgets and the report
// tables (`organizer_payment_report`); nothing is counted in the browser and no
// payment rows are loaded to build these numbers. Every table is a real
// <table> with scoped headers and a caption, so the numbers are reachable with
// a screen reader as well as with eyes.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { downloadCsv } from "@/components/registration/hardening/downloadCsv";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatDuration,
  formatPaymentWidget,
  formatReportAmount,
  PAYMENT_REPORT_IDS,
  PAYMENT_REPORT_LABELS,
  paymentReportToCsv,
} from "@/lib/payment";
import { getPaymentReport } from "@/services/payment/paymentReports.functions";

const RANGES = [7, 30, 90] as const;

export interface PaymentReportsPanelProps {
  tournamentId: string;
}

export function PaymentReportsPanel({ tournamentId }: PaymentReportsPanelProps) {
  const reportFn = useServerFn(getPaymentReport);
  const [days, setDays] = useState<number>(30);

  const query = useQuery({
    queryKey: ["payment-report", tournamentId, days],
    queryFn: () => reportFn({ data: { tournament_id: tournamentId, days } }),
  });

  if (query.isLoading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <Card>
        <CardContent className="space-y-3 p-6">
          <p className="text-sm">The payment reports could not be loaded.</p>
          <Button type="button" className="min-h-11" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { report, analytics } = query.data;
  const { revenue, turnaround, summary, trend } = report;
  const peakSubmitted = analytics.perDay.reduce((max, point) => Math.max(max, point.submitted), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label className="text-muted-foreground text-sm" htmlFor="payment-report-range">
            Period
          </label>
          <Select value={String(days)} onValueChange={(value) => setDays(Number(value))}>
            <SelectTrigger id="payment-report-range" className="min-h-11 w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((range) => (
                <SelectItem key={range} value={String(range)}>
                  Last {range} days
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap gap-2">
          {PAYMENT_REPORT_IDS.map((id) => (
            <Button
              key={id}
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => downloadCsv(paymentReportToCsv(report, id), `payment-${id}.csv`)}
            >
              {PAYMENT_REPORT_LABELS[id]} CSV
            </Button>
          ))}
        </div>
      </div>

      <section aria-label="Payment analytics" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {analytics.widgets.map((widget) => (
          <Card key={widget.id}>
            <CardHeader className="pb-2">
              <CardTitle className="text-muted-foreground text-sm font-medium">
                {widget.label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold tabular-nums">{formatPaymentWidget(widget)}</p>
              <p className="text-muted-foreground mt-1 text-sm">{widget.detail}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <section aria-labelledby="payment-summary-heading" className="space-y-3">
        <h3 id="payment-summary-heading" className="text-base font-semibold">
          Payment summary
        </h3>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <caption className="sr-only">Payments by status, with collected value</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col" className="text-right">
                  Count
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Value
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Share
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.lines.map((line) => (
                <TableRow key={line.status}>
                  <TableCell>{line.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{line.count}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatReportAmount(line.amount, summary.currency)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {(line.share * 100).toFixed(1)}%
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell>Re-upload requested</TableCell>
                <TableCell className="text-right tabular-nums">
                  {summary.reuploadRequested}
                </TableCell>
                <TableCell className="text-muted-foreground text-right text-sm">
                  history, not a status
                </TableCell>
                <TableCell />
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Total</TableCell>
                <TableCell className="text-right font-medium tabular-nums">
                  {summary.total}
                </TableCell>
                <TableCell />
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Revenue</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">
              {revenue.entryFee === 0
                ? "This tournament has no entry fee configured."
                : `${revenue.paidCount} of ${revenue.paidCount + revenue.outstandingCount} payments approved at ${formatReportAmount(revenue.entryFee, revenue.currency)} entry fee.`}
            </p>
            {revenue.collectionRate !== null ? (
              <Progress
                value={revenue.collectionRate * 100}
                aria-label={`Entry fee collected: ${(revenue.collectionRate * 100).toFixed(0)} percent`}
              />
            ) : null}
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <Stat
                label="Collected"
                value={formatReportAmount(revenue.collected, revenue.currency)}
              />
              <Stat label="Pending" value={formatReportAmount(revenue.pending, revenue.currency)} />
              <Stat
                label="Rejected"
                value={formatReportAmount(revenue.rejected, revenue.currency)}
              />
              <Stat
                label="Expected"
                value={formatReportAmount(revenue.expected, revenue.currency)}
              />
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Approval turnaround</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">
              {turnaround.decided === 0
                ? "No payment has been decided yet."
                : `${turnaround.decided} decided, ${turnaround.pending} still waiting.`}
            </p>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <Stat label="Average" value={formatDuration(turnaround.average)} />
              <Stat label="Median" value={formatDuration(turnaround.median)} />
              <Stat label="Fastest" value={formatDuration(turnaround.fastest)} />
              <Stat label="Slowest" value={formatDuration(turnaround.slowest)} />
            </dl>
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="payment-trend-heading" className="space-y-3">
        <h3 id="payment-trend-heading" className="text-base font-semibold">
          Payment trend
        </h3>
        <p className="text-muted-foreground text-sm">
          {trend.submittedTotal} submitted and {trend.approvedTotal} approved in the last {days}{" "}
          days, worth {formatReportAmount(trend.amountTotal, revenue.currency)}
          {trend.peak !== null
            ? ` · busiest day ${trend.peak.date} with ${trend.peak.submitted}`
            : ""}
          .
        </p>
        <ol className="flex h-24 items-end gap-1" aria-hidden="true">
          {analytics.perDay.map((point) => (
            <li
              key={point.date}
              className="bg-primary/70 min-h-0.5 w-full rounded-t"
              style={{
                height: peakSubmitted === 0 ? "2px" : `${(point.submitted / peakSubmitted) * 100}%`,
              }}
            />
          ))}
        </ol>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <caption className="sr-only">Payments submitted and approved per day</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Date</TableHead>
                <TableHead scope="col" className="text-right">
                  Submitted
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Approved
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Collected
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {analytics.perDay.map((point) => (
                <TableRow key={point.date}>
                  <TableCell>{point.date}</TableCell>
                  <TableCell className="text-right tabular-nums">{point.submitted}</TableCell>
                  <TableCell className="text-right tabular-nums">{point.approved}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatReportAmount(point.amount, revenue.currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}
