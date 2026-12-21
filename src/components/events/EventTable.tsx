import type { ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import {
  tableCellClass,
  tableClass,
  tableFrameClass,
  tableHeadCellClass,
  tableHeadRowClass,
  tableRowClass,
  tableScrollClass,
  tableStateCellClass,
} from "@/components/ui/table-styles";
import { formatEventDates } from "@/services/events/event-helpers";
import type { EventSummary } from "@/services/events/events.types";

interface Props {
  events: EventSummary[];
  loading?: boolean;
  actions: (ev: EventSummary) => ReactNode;
}

const CELL = tableCellClass;
const HEAD = tableHeadCellClass;
/** Secondary metadata: hidden on mobile so Name + Status + Actions always fit. */
const SECONDARY = "hidden md:table-cell";

export function EventTable({ events, loading, actions }: Props) {
  const navigate = useNavigate();
  const open = (id: string) => navigate({ to: "/events/$id", params: { id } });

  return (
    <div className={tableFrameClass}>
      <div className={tableScrollClass}>
        <table className={cn(tableClass, "table-fixed md:min-w-[760px]")}>
          <thead>
            <tr className={tableHeadRowClass}>
              <th className={cn(CELL, "font-medium", "w-auto md:w-[28%]")}>Event</th>
              <th className={cn(CELL, "font-medium", "w-[108px] md:w-[14%]")}>Status</th>
              <th className={cn(CELL, "font-medium", SECONDARY, "md:w-[12%]")}>Tournaments</th>
              <th className={cn(CELL, "font-medium", SECONDARY, "md:w-[20%]")}>Dates</th>
              <th className={cn(CELL, "font-medium", SECONDARY, "md:w-[18%]")}>Venue</th>
              <th className={cn(HEAD, "text-right", "w-[56px] md:w-[8%]")}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr className={tableRowClass}>
                <td colSpan={6} className={tableStateCellClass}>
                  Loading…
                </td>
              </tr>
            ) : events.length === 0 ? (
              <tr className={tableRowClass}>
                <td colSpan={6} className={tableStateCellClass}>
                  No events yet.
                </td>
              </tr>
            ) : (
              events.map((ev) => (
                <tr
                  key={ev.id}
                  tabIndex={0}
                  role="link"
                  aria-label={`Open event ${ev.name}`}
                  className={cn(
                    tableRowClass,
                    "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                  onClick={() => open(ev.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      open(ev.id);
                    }
                  }}
                >
                  <td className={cn(CELL, "max-w-0")}>
                    <div className="overflow-hidden text-ellipsis whitespace-nowrap font-medium text-foreground">
                      {ev.name}
                    </div>
                  </td>
                  <td className={CELL}>
                    <EventStatusPill status={ev.status} />
                  </td>
                  <td className={cn(CELL, SECONDARY, "text-text-secondary")}>{ev.section_count}</td>
                  <td className={cn(CELL, SECONDARY, "text-text-secondary")}>
                    {formatEventDates(ev.start_date, ev.end_date)}
                  </td>
                  <td className={cn(CELL, SECONDARY, "max-w-0 text-text-secondary")}>
                    <div className="overflow-hidden text-ellipsis whitespace-nowrap">
                      {[ev.venue, ev.city].filter(Boolean).join(", ") || "—"}
                    </div>
                  </td>
                  <td
                    className={cn(CELL, "text-right")}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <div className="flex justify-end">{actions(ev)}</div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EventStatusPill({ status }: { status: string }) {
  const tone =
    status === "running"
      ? "bg-bg-accent text-text-accent"
      : status === "published"
        ? "bg-bg-success text-text-success"
        : status === "draft"
          ? "bg-surface-2 text-text-muted"
          : "bg-surface-2 text-text-secondary";

  const dot =
    status === "running"
      ? "bg-text-accent status-dot-live"
      : status === "published"
        ? "bg-text-success"
        : status === "draft"
          ? "bg-text-muted"
          : "bg-text-secondary";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 type-caption-1 capitalize",
        tone,
      )}
    >
      <span
        data-status-dot={status}
        className={cn("h-2 w-2 shrink-0 rounded-full", dot)}
        aria-hidden="true"
      />
      {status}
    </span>
  );
}
