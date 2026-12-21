// Phase 5.7 — delivery dashboard: aggregate health of the notification outbox.
//
// Notification Center redesign: the analytics source is unchanged — the same
// `getNotificationStats` server fn, the same window options and the same
// counts. Only the presentation changed: clearer hierarchy, semantic status
// colours, a real chart, and an honest separation between a tracked delivery
// failure and a channel without delivery telemetry.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CircleAlert, Inbox, Info, TrendingUp } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getNotificationStats } from "@/services/notifications/notificationCenter.functions";

import {
  axisTickInterval,
  inAppReadRate,
  toChannelRows,
  toVolumePoints,
  untrackedChannels,
  volumeSummary,
  whatsappSuccessRate,
  type ChannelRow,
  type VolumePoint,
} from "./deliveryDashboard.presenter";

/** Drill-down targets the History tab already supports as filters. */
export interface HistoryDrilldown {
  channel?: "all" | "in_app" | "whatsapp" | "email";
  status?: "all" | "sent" | "failed" | "pending" | "skipped";
}

const WINDOW_OPTIONS = [
  { value: "7", label: "Last 7 days" },
  { value: "14", label: "Last 14 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

export function DeliveryDashboard({
  onDrilldown,
}: {
  onDrilldown?: (to: HistoryDrilldown) => void;
}) {
  const fetchStats = useServerFn(getNotificationStats);
  const [days, setDays] = useState(14);

  const { data, isLoading } = useQuery({
    queryKey: ["notification-stats", days],
    queryFn: () => fetchStats({ data: { days } }),
  });

  const windowLabel = WINDOW_OPTIONS.find((option) => option.value === String(days))?.label ?? "";

  const rangeControl = (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-4 sm:flex sm:flex-wrap sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        <h2 className="text-lg font-semibold tracking-tight">Delivery health</h2>
        <Label
          htmlFor="notification-window"
          className="text-muted-foreground type-subheadline font-normal"
        >
          Analyze notification delivery over:
        </Label>
      </div>
      <Select value={String(days)} onValueChange={(value) => setDays(Number(value))}>
        <SelectTrigger id="notification-window" className="w-40 shrink-0" aria-label="Time window">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {WINDOW_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        {rangeControl}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28 w-full" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-72 w-full lg:col-span-2" />
          <Skeleton className="h-72 w-full" />
        </div>
      </div>
    );
  }

  const channels = toChannelRows(data.byChannel);
  const untracked = untrackedChannels(channels);
  const waRate = whatsappSuccessRate(channels);
  const points = toVolumePoints(data.byDay);
  const readRate = inAppReadRate(data);

  return (
    <div className="space-y-6">
      {rangeControl}

      {untracked.length > 0 && (
        <div
          role="note"
          className="border-warning/40 bg-warning/10 flex gap-3 rounded-lg border p-4"
        >
          <Info className="text-warning mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="min-w-0 space-y-1 type-subheadline">
            <p className="font-medium">
              {untracked.map((row) => row.label).join(" and ")} delivery is not tracked
            </p>
            <p className="text-muted-foreground">
              In-app notifications are recorded when they are queued to the in-app channel, not when
              they are read by a recipient. Delivery success rate applies to WhatsApp only — these
              notifications are not failures.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Sent today"
          value={data.sentToday}
          hint="Notifications sent today"
          onClick={onDrilldown ? () => onDrilldown({ status: "sent" }) : undefined}
          actionLabel="View sent notifications in History"
        />
        <StatCard
          label="WhatsApp delivered"
          value={data.whatsappDelivered}
          hint="Delivered successfully"
          tone={data.whatsappDelivered > 0 ? "success" : "default"}
          onClick={onDrilldown ? () => onDrilldown({ channel: "whatsapp" }) : undefined}
          actionLabel="View WhatsApp notifications in History"
        />
        <StatCard
          label="Failed"
          value={data.failed}
          hint={data.failed > 0 ? "Delivery failures" : "No delivery failures"}
          tone={data.failed > 0 ? "bad" : "success"}
          onClick={onDrilldown ? () => onDrilldown({ status: "failed" }) : undefined}
          actionLabel="View failed notifications in History"
        />
        <StatCard
          label="WhatsApp success rate"
          value={waRate === null ? "—" : `${waRate}%`}
          hint={waRate === null ? "No WhatsApp sends in this window" : "Delivery rate"}
          tone={
            waRate === null ? "default" : waRate >= 95 ? "success" : waRate >= 80 ? "warn" : "bad"
          }
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="gap-1">
            <CardTitle className="type-callout">Volume by day</CardTitle>
            <p className="text-muted-foreground type-subheadline">
              Notifications recorded per day — {windowLabel.toLowerCase()}
            </p>
          </CardHeader>
          <CardContent>
            {points.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No notification activity"
                body="No notifications were recorded in this period."
              />
            ) : (
              <VolumeChart points={points} summary={volumeSummary(points, data.days)} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="gap-1">
            <CardTitle className="type-callout">Channel usage</CardTitle>
            <p className="text-muted-foreground type-subheadline">
              Delivery per channel in this window
            </p>
          </CardHeader>
          <CardContent className="space-y-5">
            {channels.length === 0 && (
              <EmptyState
                icon={Inbox}
                title="No channel activity"
                body="No notifications were routed to a channel in this period."
              />
            )}
            {channels.map((row) => (
              <ChannelBar key={row.channel} row={row} />
            ))}
            {data.inAppTotal > 0 && (
              <div className="border-border space-y-2 border-t pt-4">
                <div className="flex items-center justify-between gap-3 type-subheadline">
                  <span className="text-muted-foreground">In-app read rate</span>
                  <span className="font-semibold tabular-nums">{readRate}%</span>
                </div>
                <Meter value={readRate} tone="neutral" label="In-app read rate" />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="gap-1">
          <CardTitle className="type-callout">Failure reasons</CardTitle>
          <p className="text-muted-foreground type-subheadline">
            Grouped by the error reported for each tracked delivery
          </p>
        </CardHeader>
        <CardContent>
          {data.failureReasons.length === 0 ? (
            <EmptyState
              icon={TrendingUp}
              tone="success"
              title="No delivery failures"
              body="All tracked notifications were delivered successfully in this period."
            />
          ) : (
            <ul className="divide-border divide-y">
              {data.failureReasons.map((entry) => {
                const count = Number(entry.total);
                return (
                  <li
                    key={entry.reason}
                    className="flex items-center justify-between gap-4 py-2.5 type-subheadline first:pt-0 last:pb-0"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <CircleAlert className="text-destructive size-4 shrink-0" aria-hidden />
                      <span className="truncate">{entry.reason}</span>
                    </span>
                    <Badge variant="destructive" className="shrink-0 tabular-nums">
                      {count} {count === 1 ? "failure" : "failures"}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

interface TooltipPoint {
  payload: VolumePoint;
}

function VolumeTooltip({ active, payload }: { active?: boolean; payload?: TooltipPoint[] }) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div className="border-border bg-popover text-popover-foreground rounded-lg border px-3 py-2 shadow-md">
      <p className="type-subheadline font-medium">{point.label}</p>
      <div className="bg-border my-2 h-px" />
      <ul className="space-y-1 type-caption-1">
        <li className="flex items-center justify-between gap-6">
          <span className="text-muted-foreground">Total</span>
          <span className="font-semibold tabular-nums">{point.total}</span>
        </li>
        <li className="flex items-center justify-between gap-6">
          <span className="text-muted-foreground">Sent</span>
          <span className="font-semibold tabular-nums">{point.sent}</span>
        </li>
        <li className="flex items-center justify-between gap-6">
          <span className="text-muted-foreground">Failed</span>
          <span
            className={cn("font-semibold tabular-nums", point.failed > 0 && "text-destructive")}
          >
            {point.failed}
          </span>
        </li>
      </ul>
    </div>
  );
}

function VolumeChart({ points, summary }: { points: VolumePoint[]; summary: string }) {
  return (
    <div role="img" aria-label={summary}>
      <p className="sr-only">{summary}</p>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={points} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            interval={axisTickInterval(points.length)}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            width={44}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.4 }} content={<VolumeTooltip />} />
          <Bar dataKey="sent" stackId="volume" fill="var(--primary)" radius={[0, 0, 0, 0]} />
          <Bar dataKey="failed" stackId="volume" fill="var(--destructive)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChannelBar({ row }: { row: ChannelRow }) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
        <span className="truncate type-subheadline font-medium">{row.label}</span>
        <span className="type-subheadline font-semibold tabular-nums">
          {row.tracked ? `${row.successRate}%` : `${row.total} sent`}
        </span>
      </div>
      <Meter
        value={row.tracked ? (row.successRate ?? 0) : 100}
        tone={row.tracked ? (row.failed > 0 ? "warn" : "success") : "muted"}
        label={`${row.label} delivery`}
      />
      <p className="text-muted-foreground type-caption-1">
        {row.tracked ? (
          <>
            {row.sent} / {row.total} delivered
            {row.failed > 0 && <span className="text-destructive"> · {row.failed} failed</span>}
          </>
        ) : (
          <>Delivery tracking unavailable</>
        )}
      </p>
    </div>
  );
}

function Meter({
  value,
  tone,
  label,
}: {
  value: number;
  tone: "success" | "warn" | "muted" | "neutral";
  label: string;
}) {
  const fill = {
    success: "bg-success",
    warn: "bg-warning",
    muted: "bg-muted-foreground/30",
    neutral: "bg-primary",
  }[tone];
  return (
    <div
      className="bg-muted h-2 w-full overflow-hidden rounded-full"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cn("h-full rounded-full transition-all", fill)}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  body,
  tone = "muted",
}: {
  icon: typeof Inbox;
  title: string;
  body: string;
  tone?: "muted" | "success";
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
      <Icon
        className={cn("size-6", tone === "success" ? "text-success" : "text-muted-foreground")}
        aria-hidden
      />
      <p className="type-subheadline font-medium">{title}</p>
      <p className="text-muted-foreground max-w-sm type-subheadline">{body}</p>
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  tone = "default",
  onClick,
  actionLabel,
}: {
  label: string;
  value: number | string;
  hint: string;
  tone?: "default" | "success" | "warn" | "bad";
  onClick?: () => void;
  actionLabel?: string;
}) {
  const valueClass = {
    default: "text-foreground",
    success: "text-success",
    warn: "text-warning",
    bad: "text-destructive",
  }[tone];

  const body = (
    <>
      <CardHeader className="pb-2">
        <CardTitle className="text-muted-foreground type-subheadline font-medium">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        <p className={cn("text-3xl font-semibold tabular-nums", valueClass)}>{value}</p>
        <p className="text-muted-foreground type-caption-1">{hint}</p>
      </CardContent>
    </>
  );

  if (!onClick) return <Card>{body}</Card>;

  return (
    <Card
      role="button"
      tabIndex={0}
      aria-label={actionLabel}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onClick();
        }
      }}
      className="hover:border-primary/40 focus-visible:ring-ring cursor-pointer transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      {body}
    </Card>
  );
}
