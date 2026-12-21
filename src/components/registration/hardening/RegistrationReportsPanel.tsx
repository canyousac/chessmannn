// Phase 2.6 — registration reports and analytics.
//
// One pre-aggregated server round trip feeds both the widgets and the report
// tables (`organizer_registration_report`); nothing is counted in the browser
// and no registration rows are loaded to build these numbers.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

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
import { formatWidget } from "@/lib/registration/analytics";
import { REPORT_LABELS, reportToCsv, type RegistrationReportId } from "@/lib/registration/reports";
import { getRegistrationReport } from "@/services/registration/registrationHardening.functions";

import { downloadCsv } from "./downloadCsv";

const RANGES = [7, 30, 90] as const;
const REPORT_IDS: readonly RegistrationReportId[] = [
  "summary",
  "capacity",
  "duplicates",
  "trend",
  "sources",
];

export interface RegistrationReportsPanelProps {
  tournamentId: string;
}

export function RegistrationReportsPanel({ tournamentId }: RegistrationReportsPanelProps) {
  const reportFn = useServerFn(getRegistrationReport);
  const [days, setDays] = useState<number>(30);

  const query = useQuery({
    queryKey: ["registration-report", tournamentId, days],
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
          <p className="type-subheadline">The reports could not be loaded.</p>
          <Button type="button" className="min-h-11" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { report, analytics } = query.data;
  const peakSubmitted = analytics.perDay.reduce((max, point) => Math.max(max, point.submitted), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label
            className="text-muted-foreground type-subheadline"
            htmlFor="registration-report-range"
          >
            Period
          </label>
          <Select value={String(days)} onValueChange={(value) => setDays(Number(value))}>
            <SelectTrigger id="registration-report-range" className="min-h-11 w-40">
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
          {REPORT_IDS.map((id) => (
            <Button
              key={id}
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => downloadCsv(reportToCsv(report, id), `registration-${id}.csv`)}
            >
              {REPORT_LABELS[id]} CSV
            </Button>
          ))}
        </div>
      </div>

      <section
        aria-label="Registration analytics"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        {analytics.widgets.map((widget) => (
          <Card key={widget.id}>
            <CardHeader className="pb-2">
              <CardTitle className="text-muted-foreground type-subheadline font-medium">
                {widget.label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold tabular-nums">{formatWidget(widget)}</p>
              <p className="text-muted-foreground mt-1 type-subheadline">{widget.detail}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <section aria-labelledby="registration-summary-heading" className="space-y-3">
        <h3 id="registration-summary-heading" className="type-callout font-semibold">
          Registration summary
        </h3>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <caption className="sr-only">Registrations by status</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col" className="text-right">
                  Count
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Share
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.summary.lines.map((line) => (
                <TableRow key={line.status}>
                  <TableCell>{line.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{line.count}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {(line.share * 100).toFixed(1)}%
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="font-medium">Total</TableCell>
                <TableCell className="text-right font-medium tabular-nums">
                  {report.summary.total}
                </TableCell>
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="type-callout">Capacity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="type-subheadline">{report.capacity.reason}</p>
            {report.capacity.utilization !== null ? (
              <Progress
                value={report.capacity.utilization * 100}
                aria-label={`Capacity used: ${(report.capacity.utilization * 100).toFixed(0)} percent`}
              />
            ) : null}
            <dl className="grid grid-cols-2 gap-2 type-subheadline">
              <Stat label="Capacity" value={report.capacity.capacity ?? "Unlimited"} />
              <Stat label="Consumed" value={report.capacity.consumed} />
              <Stat label="Remaining" value={report.capacity.remaining ?? "Unlimited"} />
              <Stat label="Waitlisted" value={report.capacity.waitlisted} />
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="type-callout">Duplicates</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="type-subheadline">
              {report.duplicates.flagged} flagged · {(report.duplicates.rate * 100).toFixed(1)}% of
              all registrations
            </p>
            <ul className="flex flex-wrap gap-2">
              {report.duplicates.byConfidence.map((item) => (
                <li key={item.confidence}>
                  <Badge variant="outline" className="capitalize">
                    {item.confidence}: {item.count}
                  </Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="registration-trend-heading" className="space-y-3">
        <h3 id="registration-trend-heading" className="type-callout font-semibold">
          Submission trend
        </h3>
        <p className="text-muted-foreground type-subheadline">
          {report.trend.submittedTotal} submitted and {report.trend.approvedTotal} approved in the
          last {days} days
          {report.trend.peak !== null
            ? ` · busiest day ${report.trend.peak.date} with ${report.trend.peak.submitted}`
            : ""}
          .
        </p>
        <ol className="flex items-end gap-1" aria-hidden="true">
          {analytics.perDay.map((point) => (
            <li
              key={point.date}
              className="bg-primary/70 w-full rounded-t"
              style={{
                height: `${peakSubmitted === 0 ? 2 : Math.max(2, (point.submitted / peakSubmitted) * 72)}px`,
              }}
            />
          ))}
        </ol>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <caption className="sr-only">Registrations submitted and approved per day</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Day</TableHead>
                <TableHead scope="col" className="text-right">
                  Submitted
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Approved
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {analytics.perDay.map((point) => (
                <TableRow key={point.date}>
                  <TableCell>{point.date}</TableCell>
                  <TableCell className="text-right tabular-nums">{point.submitted}</TableCell>
                  <TableCell className="text-right tabular-nums">{point.approved}</TableCell>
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
      <dt className="text-muted-foreground type-caption-1 uppercase tracking-wide">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
