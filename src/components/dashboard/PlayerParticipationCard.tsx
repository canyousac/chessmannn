import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PeriodSelect } from "./PeriodSelect";
import type {
  DashboardPeriod,
  ParticipationOverview,
  ParticipationPoint,
} from "@/services/dashboard/dashboard.types";

const EVENTS_COLOR = "var(--success)";
const TOURNAMENTS_COLOR = "var(--warning)";

interface TooltipPayloadItem {
  payload: ParticipationPoint;
}

function ParticipationTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
}) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  const rows = [
    { label: "Events", value: point.events, color: EVENTS_COLOR },
    { label: "Tournaments", value: point.tournaments, color: TOURNAMENTS_COLOR },
    { label: "Players", value: point.players, color: "var(--muted-foreground)" },
  ];
  return (
    <div className="max-w-[200px] rounded-lg border border-border bg-popover px-3 py-2 text-popover-foreground shadow-md">
      <p className="type-subheadline font-medium">{point.month}</p>
      <div className="my-2 h-px bg-border" />
      <ul className="space-y-1">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center justify-between gap-4 type-caption-1">
            <span className="flex items-center gap-2 text-muted-foreground">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: row.color }}
                aria-hidden
              />
              {row.label}
            </span>
            <span className="font-semibold tabular-nums">{row.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Kpi({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="type-caption-1 uppercase tracking-wide text-muted-foreground">{label}</p>
    </div>
  );
}

export function PlayerParticipationCard({
  data,
  isLoading,
  isError,
  period,
  onPeriodChange,
}: {
  data: ParticipationOverview | undefined;
  isLoading: boolean;
  isError: boolean;
  period: DashboardPeriod;
  onPeriodChange: (period: DashboardPeriod) => void;
}) {
  const hasData =
    !!data && data.series.some((p) => p.events > 0 || p.tournaments > 0 || p.players > 0);

  return (
    <Card className="min-w-0">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <h2 className="type-callout font-semibold tracking-tight">Player Participation</h2>
        <PeriodSelect
          value={period}
          onChange={onPeriodChange}
          label="Player participation period"
        />
      </CardHeader>
      <CardContent className="space-y-5">
        {isError ? (
          <p className="py-10 text-center type-subheadline text-muted-foreground">
            Participation data couldn&apos;t be loaded right now.
          </p>
        ) : isLoading || !data ? (
          <>
            <div className="grid grid-cols-3 gap-4">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
            <Skeleton className="h-52 w-full" />
          </>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-4">
              <Kpi value={data.totalPlayers} label="Players" />
              <Kpi value={data.totalEvents} label="Events" />
              <Kpi value={data.totalTournaments} label="Tournaments" />
            </div>

            <div className="flex flex-wrap items-center gap-4 type-caption-1 uppercase tracking-wide text-muted-foreground">
              <span className="flex items-center gap-2">
                <span
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: EVENTS_COLOR }}
                  aria-hidden
                />
                Events
              </span>
              <span className="flex items-center gap-2">
                <span
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: TOURNAMENTS_COLOR }}
                  aria-hidden
                />
                Tournaments
              </span>
            </div>

            {hasData ? (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.series} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="participationEvents" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={EVENTS_COLOR} stopOpacity={0.28} />
                        <stop offset="100%" stopColor={EVENTS_COLOR} stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="participationTournaments" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={TOURNAMENTS_COLOR} stopOpacity={0.28} />
                        <stop offset="100%" stopColor={TOURNAMENTS_COLOR} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="shortMonth"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    />
                    <Tooltip
                      cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
                      content={<ParticipationTooltip />}
                    />
                    <Area
                      type="monotone"
                      dataKey="events"
                      stroke={EVENTS_COLOR}
                      strokeWidth={2}
                      fill="url(#participationEvents)"
                      dot={false}
                      activeDot={{ r: 4, stroke: "var(--background)", strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="tournaments"
                      stroke={TOURNAMENTS_COLOR}
                      strokeWidth={2}
                      fill="url(#participationTournaments)"
                      dot={false}
                      activeDot={{ r: 4, stroke: "var(--background)", strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="py-10 text-center type-subheadline text-muted-foreground">
                No participation data available
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
