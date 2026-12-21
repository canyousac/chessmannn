// Event information panel shown directly under the hero banner.
//
// Presentation only: every row comes from real event data and rows without a
// value are never rendered (no "N/A" placeholders).

import { CalendarDays, Clock, Hourglass, Languages, MapPin, UserRound } from "lucide-react";

import {
  formatEventDateRange,
  formatEventLocationLine,
  formatStartTime,
  type EventDetailsBranding,
} from "@/lib/events/event-details";

export interface EventInformationRow {
  key: string;
  icon: typeof CalendarDays;
  label: string;
  value: string;
  hint?: string;
}

export function buildEventInformationRows(
  details: EventDetailsBranding,
  event: {
    venue?: string | null;
    city?: string | null;
    country?: string | null;
    start_date?: string | null;
    end_date?: string | null;
  },
): EventInformationRow[] {
  const rows: EventInformationRow[] = [];

  const date = formatEventDateRange(event.start_date, event.end_date);
  if (date) rows.push({ key: "date", icon: CalendarDays, label: "Date", value: date });

  const time = formatStartTime(details.start_time);
  if (time) rows.push({ key: "time", icon: Clock, label: "Start time", value: time });

  if (details.duration)
    rows.push({ key: "duration", icon: Hourglass, label: "Duration", value: details.duration });

  if (details.age_limit)
    rows.push({ key: "age", icon: UserRound, label: "Age limit", value: details.age_limit });

  if (details.languages)
    rows.push({ key: "languages", icon: Languages, label: "Languages", value: details.languages });

  const location = formatEventLocationLine(details, event);
  if (location) {
    rows.push({
      key: "location",
      icon: MapPin,
      label: "Location",
      value: location,
      ...(details.location_details.trim() ? { hint: details.location_details.trim() } : {}),
    });
  }

  return rows;
}

export function EventInformationPanel({ rows }: { rows: readonly EventInformationRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="event-information" className="space-y-3">
      <h2 id="event-information" className="sr-only">
        Event information
      </h2>
      <ul className="grid grid-cols-1 gap-x-8 gap-y-4 rounded-lg border p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
        {rows.map((row) => (
          <li key={row.key} className="flex min-w-0 items-start gap-3">
            <row.icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="min-w-0">
              <span className="text-muted-foreground block text-xs">{row.label}</span>
              <span className="block text-sm font-medium break-words">{row.value}</span>
              {row.hint ? (
                <span className="text-foreground/80 mt-0.5 block text-xs whitespace-pre-line">
                  {row.hint}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
