import { CalendarDays, MapPin, Users } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatEventDates } from "@/services/events/event-helpers";

interface DetailInfoStripProps {
  startDate?: string | null;
  endDate?: string | null;
  venue?: string | null;
  location?: string | null;
  venueInherited?: boolean;
  dateInherited?: boolean;
  playerCount: number;
  fieldLabel?: string;
  sectionCount?: number;
  currentRound?: number;
  totalRounds?: number;
  className?: string;
}

function dateProgress(start: string | null | undefined, end: string | null | undefined) {
  if (!start || !end) return null;
  const startDay = Date.parse(`${start}T00:00:00Z`);
  const endDay = Date.parse(`${end}T00:00:00Z`);
  const today = new Date();
  const nowDay = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (![startDay, endDay, nowDay].every(Number.isFinite) || endDay < startDay) return null;

  const total = Math.round((endDay - startDay) / 86_400_000) + 1;
  const day = Math.round((nowDay - startDay) / 86_400_000) + 1;
  const active = Math.max(0, Math.min(total, day));
  const label =
    day < 1
      ? `Starts in ${1 - day} ${1 - day === 1 ? "day" : "days"}`
      : day > total
        ? "Ended"
        : day === total
          ? `Day ${day} of ${total} · last day`
          : `Day ${day} of ${total} · ${total - day} days left`;
  return { total, active, label };
}

function ProgressMarks({ active, total }: { active: number; total: number }) {
  const marks = Math.min(total, 31);
  if (marks <= 0) return null;
  const filled = Math.ceil((active / total) * marks);
  return (
    <div className="mt-2 flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
      {Array.from({ length: marks }, (_, index) => (
        <span
          key={index}
          className={cn(
            "min-w-0 flex-1 rounded-full bg-hairline",
            index < filled && "bg-text-accent",
          )}
        />
      ))}
    </div>
  );
}

export function DetailInfoStrip({
  startDate,
  endDate,
  venue,
  location,
  venueInherited = false,
  dateInherited = false,
  playerCount,
  fieldLabel = "Field",
  sectionCount,
  currentRound,
  totalRounds,
  className,
}: DetailInfoStripProps) {
  const dates = formatEventDates(startDate ?? null, endDate ?? null);
  const progress = dateProgress(startDate, endDate);
  const hasRounds = typeof currentRound === "number" && typeof totalRounds === "number";

  return (
    <section
      className={cn(
        "grid grid-cols-2 overflow-hidden rounded-2xl border border-hairline bg-surface-0 md:grid-cols-[1.25fr_1fr_1.15fr]",
        className,
      )}
      aria-label="Event details"
    >
      <div className="col-span-2 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 border-b border-hairline px-4 py-4 md:col-span-1 md:border-r md:border-b-0 md:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-text-primary">
          <CalendarDays className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="type-caption-1 text-text-muted">Dates</p>
          <p className="mt-0.5 break-words text-lg leading-tight font-medium text-text-primary md:text-xl">
            {dates}
          </p>
          <p className="mt-1 text-xs text-text-secondary">
            {progress?.label ??
              (dateInherited ? "Inherited from event" : "Schedule to be confirmed")}
            {progress && dateInherited ? " · inherited from event" : ""}
          </p>
          {progress ? <ProgressMarks active={progress.active} total={progress.total} /> : null}
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 py-4 md:border-r md:border-hairline md:px-5">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-text-primary md:size-10">
          <MapPin className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="type-caption-1 text-text-muted">Venue</p>
          <p className="mt-0.5 truncate text-lg leading-tight font-medium text-text-primary md:text-xl">
            {venue || location || "TBC"}
          </p>
          <p className="mt-1 line-clamp-2 text-xs text-text-secondary">
            {location || (venueInherited ? "Inherited from event" : "Location to be confirmed")}
            {location && venueInherited ? " · inherited from event" : ""}
          </p>
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 border-l border-hairline px-4 py-4 md:border-l-0 md:px-5">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-text-primary md:size-10">
          <Users className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="type-caption-1 text-text-muted">{fieldLabel}</p>
          <p className="mt-0.5 text-lg leading-tight font-medium text-text-primary md:text-xl">
            {playerCount} <span className="text-sm font-normal text-text-muted">players</span>
          </p>
          <p className="mt-1 truncate text-xs text-text-secondary">
            {typeof sectionCount === "number"
              ? `${sectionCount} ${sectionCount === 1 ? "section" : "sections"}`
              : hasRounds
                ? `Round ${currentRound} of ${totalRounds}`
                : "Player field"}
          </p>
          {hasRounds && totalRounds > 0 ? (
            <ProgressMarks active={currentRound} total={totalRounds} />
          ) : null}
        </div>
      </div>
    </section>
  );
}
