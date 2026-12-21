/**
 * Date + time picker that closes itself once a date and time are chosen.
 * Value shape matches `<input type="datetime-local">` (YYYY-MM-DDTHH:mm).
 */
import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface Props {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

function parse(value: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toLocal(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DateTimeField({ id, value, onChange, placeholder = "Pick date and time" }: Props) {
  const [open, setOpen] = useState(false);
  const current = parse(value);
  const [time, setTime] = useState(() =>
    current ? `${pad(current.getHours())}:${pad(current.getMinutes())}` : "09:00",
  );

  const label = current
    ? current.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "";

  const commit = (date: Date, hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    const next = new Date(date);
    next.setHours(h ?? 0, m ?? 0, 0, 0);
    onChange(toLocal(next));
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next && current) setTime(`${pad(current.getHours())}:${pad(current.getMinutes())}`);
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          className="border-input bg-background focus-visible:ring-ring flex h-10 w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm focus-visible:ring-2 focus-visible:outline-none"
        >
          <CalendarDays className="text-muted-foreground size-4 shrink-0" />
          <span className={cn("truncate", !current && "text-muted-foreground")}>
            {label || placeholder}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={current ?? undefined}
          defaultMonth={current ?? undefined}
          onSelect={(date) => {
            if (!date) return;
            commit(date, time);
            setOpen(false);
          }}
          className="pointer-events-auto p-3"
        />
        <div className="border-border flex items-center gap-2 border-t p-3">
          <input
            type="time"
            aria-label="Time"
            value={time}
            onChange={(event) => {
              setTime(event.target.value);
              if (current && event.target.value) commit(current, event.target.value);
            }}
            className="border-input bg-background h-9 flex-1 rounded-md border px-2 text-sm"
          />
          <Button type="button" size="sm" onClick={() => setOpen(false)}>
            Done
          </Button>
          {current && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
