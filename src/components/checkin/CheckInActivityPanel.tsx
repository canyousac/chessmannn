// Phase 6.1 — the Live Activity side panel.
//
// Same derived attendance timeline as before (`buildAttendanceTimeline`):
// persisted check-ins from the roster plus this session's desk actions. No new
// query, no invented events.

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatCheckedInAt } from "@/lib/checkin/attendance";
import { ATTENDANCE_EVENT_LABELS, methodLabel, type AttendanceEvent } from "@/lib/checkin/timeline";
import { cn } from "@/lib/utils";

export interface CheckInActivityPanelProps {
  events: AttendanceEvent[];
}

const DOT: Readonly<Record<AttendanceEvent["kind"], string>> = {
  check_in: "bg-primary",
  bulk_check_in: "bg-primary",
  undo: "bg-destructive",
};

export function CheckInActivityPanel({ events }: CheckInActivityPanelProps) {
  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="type-callout">Live Activity</CardTitle>
        <span className="inline-flex items-center gap-1.5 type-caption-1 font-medium text-muted-foreground">
          <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
          Live
        </span>
      </CardHeader>
      <CardContent className="pt-0">
        {events.length === 0 ? (
          <p className="type-subheadline text-muted-foreground">No attendance activity yet.</p>
        ) : (
          <ScrollArea className="max-h-[26rem] pr-2">
            <ol className="space-y-4" aria-label="Attendance activity">
              {events.map((event) => (
                <li key={event.id} className="flex gap-3">
                  <span
                    className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[event.kind])}
                    aria-hidden
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="type-caption-1 tabular-nums text-muted-foreground">
                      {formatCheckedInAt(event.at)}
                    </p>
                    <p className="truncate type-subheadline font-medium">{event.label}</p>
                    <p className="type-caption-1 text-muted-foreground">
                      {ATTENDANCE_EVENT_LABELS[event.kind]}
                      {event.detail ? ` · ${event.detail}` : ""}
                    </p>
                    {event.method ? (
                      <Badge variant="outline" className="text-[0.65rem]">
                        {methodLabel(event.method)}
                      </Badge>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
}
