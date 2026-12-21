/**
 * Apple-style combined start/end date field.
 *
 * Renders one trigger ("Sep 16, 2026 → Sep 18, 2026") that opens a calendar
 * popover with range selection, month navigation, a month dropdown, a compact
 * summary and a Done action. Values are plain calendar dates (YYYY-MM-DD) and
 * are never converted to timestamps, so no timezone shifts are possible.
 */
import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  formatIso,
  monthOf,
  MONTHS,
  rangeDuration,
  todayIso,
  toIso,
  WEEKDAYS,
  type IsoDate,
} from "@/lib/dates/date-range";

interface Props {
  id?: string;
  start: IsoDate | null;
  end: IsoDate | null;
  onChange: (range: { start: IsoDate | null; end: IsoDate | null }) => void;
  /** Earliest selectable calendar date. Defaults to today. */
  minDate?: IsoDate;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function DateRangeField({
  id,
  start,
  end,
  onChange,
  minDate,
  placeholder = "Select start and end date",
  disabled,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const floor = minDate ?? todayIso();
  const initialCursor = monthOf(start) ?? monthOf(floor) ?? { year: 2026, month: 0 };
  const [cursor, setCursor] = useState(initialCursor);
  // Tracks whether the next click sets the start or completes the range.
  const [picking, setPicking] = useState<"start" | "end">(start && !end ? "end" : "start");

  useEffect(() => {
    if (open) {
      setCursor(monthOf(start) ?? monthOf(floor) ?? initialCursor);
      setPicking(start && !end ? "end" : "start");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const cells = useMemo(() => {
    const first = new Date(cursor.year, cursor.month, 1);
    const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
    const lead = first.getDay();
    const out: (number | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= daysInMonth; d += 1) out.push(d);
    return out;
  }, [cursor]);

  const today = todayIso();
  const duration = rangeDuration(start, end);

  const label =
    start && end
      ? `${formatIso(start)} → ${formatIso(end)}`
      : start
        ? `${formatIso(start)} → …`
        : "";

  const handlePick = (iso: IsoDate) => {
    if (picking === "start" || !start) {
      onChange({ start: iso, end: null });
      setPicking("end");
      return;
    }
    if (iso < start) onChange({ start: iso, end: start });
    else onChange({ start, end: iso });
    setPicking("start");
    // The range is complete (start and end both set): close the picker,
    // matching the Done action without an extra tap.
    setOpen(false);
  };

  const shift = (delta: number) => {
    const m = cursor.month + delta;
    setCursor({ year: cursor.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          className={cn(
            "border-input bg-background ring-offset-background focus-visible:ring-ring flex h-10 w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
            open && "border-primary ring-primary/20 ring-2",
            className,
          )}
        >
          <CalendarDays className="text-muted-foreground size-4 shrink-0" />
          <span className={cn("truncate", !start && "text-muted-foreground")}>
            {label || placeholder}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        avoidCollisions
        className="w-[min(340px,calc(100vw-2rem))] p-3"
      >
        <div className="mb-2 flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Previous month"
            onClick={() => shift(-1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" className="h-8 text-sm font-semibold">
                {MONTHS[cursor.month]} {cursor.year}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="max-h-64 overflow-y-auto">
              {MONTHS.map((m, i) => (
                <DropdownMenuItem key={m} onSelect={() => setCursor({ ...cursor, month: i })}>
                  {m}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Next month"
            onClick={() => shift(1)}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>

        <p className="text-muted-foreground mb-2 text-xs">
          {picking === "end" && start ? "Select the end date" : "Select the start date"}
        </p>

        <div className="text-muted-foreground mb-1 grid grid-cols-7 text-center text-[11px] font-medium">
          {WEEKDAYS.map((d, i) => (
            <span key={`${d}-${i}`}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-1">
          {cells.map((day, i) => {
            if (day == null) return <span key={`empty-${i}`} />;
            const iso = toIso(cursor.year, cursor.month, day);
            const isDisabled = iso < floor;
            const isStart = iso === start;
            const isEnd = iso === end;
            const inRange = Boolean(start && end && iso > start && iso < end);
            return (
              <button
                key={iso}
                type="button"
                disabled={isDisabled}
                aria-label={formatIso(iso)}
                aria-pressed={isStart || isEnd}
                onClick={() => handlePick(iso)}
                className={cn(
                  "mx-auto flex size-9 items-center justify-center text-sm transition-colors",
                  "rounded-md",
                  inRange && "bg-primary/15 text-foreground rounded-none",
                  isStart && "bg-primary text-primary-foreground rounded-md font-semibold",
                  isEnd && "bg-primary text-primary-foreground rounded-md font-semibold",
                  !isStart && !isEnd && !inRange && "hover:bg-muted",
                  iso === today && !isStart && !isEnd && "ring-primary/50 ring-1",
                  isDisabled && "text-muted-foreground/40 cursor-not-allowed hover:bg-transparent",
                )}
              >
                {day}
              </button>
            );
          })}
        </div>

        <div className="bg-muted/40 mt-3 grid grid-cols-3 gap-2 rounded-md p-2 text-center">
          <div>
            <p className="text-muted-foreground text-[10px] tracking-wide uppercase">Start date</p>
            <p className="text-sm font-medium">{formatIso(start) || "—"}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-[10px] tracking-wide uppercase">End date</p>
            <p className="text-sm font-medium">{formatIso(end) || "—"}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-[10px] tracking-wide uppercase">Duration</p>
            <p className="text-sm font-medium">
              {duration ? `${duration} ${duration === 1 ? "Day" : "Days"}` : "—"}
            </p>
          </div>
        </div>

        <div className="mt-3 flex justify-end">
          <Button type="button" size="sm" onClick={() => setOpen(false)}>
            Done
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
