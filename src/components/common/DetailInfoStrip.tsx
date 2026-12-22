import { CalendarDays, MapPin, Users } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { formatEventDates } from "@/services/events/event-helpers";

interface DetailInfoStripProps {
  startDate?: string | null;
  endDate?: string | null;
  venue?: string | null;
  location?: string | null;
  venueInherited?: boolean;
  dateInherited?: boolean;
  playerCount?: number;
  fieldLabel?: string;
  /** Custom third-column value (e.g. included tournament count on a listing card). */
  fieldValue?: ReactNode;
  /** Custom third-column supporting line. */
  fieldSub?: ReactNode;
  sectionCount?: number;
  currentRound?: number;
  totalRounds?: number;
  /** `card` adds a compact, container-aware layout for discovery listing cards. */
  variant?: "default" | "card";
  ariaLabel?: string;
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
  fieldValue,
  fieldSub,
  sectionCount,
  currentRound,
  totalRounds,
  variant = "default",
  ariaLabel = "Event details",
  className,
}: DetailInfoStripProps) {
  const isCard = variant === "card";
  const dates = formatEventDates(startDate ?? null, endDate ?? null);
  const progress = dateProgress(startDate, endDate);
  const hasRounds = typeof currentRound === "number" && typeof totalRounds === "number";

  const dateSub =
    progress?.label ??
    (dateInherited ? "Inherited from event" : isCard ? "Schedule TBC" : "Schedule to be confirmed");
  const venueFallback = isCard ? "Location TBC" : "Location to be confirmed";
  const venueSub =
    venue && location
      ? `${location}${venueInherited ? " · inherited from event" : ""}`
      : venue
        ? venueInherited
          ? "Inherited from event"
          : venueFallback
        : venueInherited
          ? "Inherited from event"
          : location
            ? null
            : venueFallback;

  const resolvedFieldValue =
    fieldValue !== undefined ? (
      fieldValue
    ) : typeof playerCount === "number" ? (
      <>
        {playerCount}{" "}
        <span className={cn("font-normal", isCard ? "text-sm" : "text-sm")}>players</span>
      </>
    ) : (
      <span className="text-text-muted">TBC</span>
    );

  const resolvedFieldSub =
    fieldSub !== undefined
      ? fieldSub
      : typeof sectionCount === "number"
        ? `${sectionCount} ${sectionCount === 1 ? "section" : "sections"}`
        : hasRounds
          ? `Round ${currentRound} of ${totalRounds}`
          : "Player field";

  const iconClass = isCard
    ? "size-9 shrink-0 rounded-full bg-surface-2 text-text-primary @[34rem]:size-10"
    : "size-10 shrink-0 rounded-full bg-surface-2 text-text-primary";
  const secondaryIconClass = isCard
    ? iconClass
    : "size-8 shrink-0 rounded-full bg-surface-2 text-text-primary md:size-10";
  const valueClass = isCard
    ? "mt-0.5 break-words text-[0.9375rem] leading-tight font-medium text-text-primary @[34rem]:text-base"
    : "mt-0.5 break-words text-lg leading-tight font-medium text-text-primary md:text-xl";
  const subClass = isCard
    ? "mt-1 text-[0.6875rem] leading-snug text-text-secondary"
    : "mt-1 text-xs text-text-secondary";

  const strip = (
    <section
      className={cn(
        "grid overflow-hidden border border-hairline bg-surface-0",
        isCard
          ? "grid-cols-1 rounded-xl @[30rem]:grid-cols-[1.15fr_0.9fr_1fr]"
          : "grid-cols-2 rounded-2xl md:grid-cols-[1.25fr_1fr_1.15fr]",
        className,
      )}
      aria-label={ariaLabel}
    >
      <div
        className={cn(
          "grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 border-b border-hairline",
          isCard
            ? "px-3 py-3 @[30rem]:border-r @[30rem]:border-b-0 @[34rem]:px-4 @[34rem]:py-4"
            : "col-span-2 px-4 py-4 md:col-span-1 md:border-r md:border-b-0 md:px-5",
        )}
      >
        <span className={cn("grid place-items-center", iconClass)}>
          <CalendarDays className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="type-caption-1 text-text-muted">Dates</p>
          <p className={valueClass}>{dates}</p>
          <p className={subClass}>
            {dateSub}
            {progress && dateInherited ? " · inherited from event" : ""}
          </p>
          {progress ? <ProgressMarks active={progress.active} total={progress.total} /> : null}
        </div>
      </div>

      <div
        className={cn(
          "grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3",
          isCard
            ? "border-b border-hairline px-3 py-3 @[30rem]:border-r @[30rem]:border-b-0 @[34rem]:px-4 @[34rem]:py-4"
            : "px-4 py-4 md:border-r md:border-hairline md:px-5",
        )}
      >
        <span className={cn("grid place-items-center", secondaryIconClass)}>
          <MapPin className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="type-caption-1 text-text-muted">Venue</p>
          <p className={valueClass}>{venue || location || "TBC"}</p>
          {venueSub ? <p className={subClass}>{venueSub}</p> : null}
        </div>
      </div>

      <div
        className={cn(
          "grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3",
          isCard
            ? "px-3 py-3 @[34rem]:px-4 @[34rem]:py-4"
            : "border-l border-hairline px-4 py-4 md:border-l-0 md:px-5",
        )}
      >
        <span className={cn("grid place-items-center", secondaryIconClass)}>
          <Users className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="type-caption-1 text-text-muted">{fieldLabel}</p>
          <p className={valueClass}>{resolvedFieldValue}</p>
          {resolvedFieldSub ? <p className={subClass}>{resolvedFieldSub}</p> : null}
          {!isCard && hasRounds && totalRounds > 0 ? (
            <ProgressMarks active={currentRound} total={totalRounds} />
          ) : null}
        </div>
      </div>
    </section>
  );

  return isCard ? <div className="@container">{strip}</div> : strip;
}
