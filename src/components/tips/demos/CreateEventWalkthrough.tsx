// Scripted walkthrough of Tournaments → New event, built from the same
// Button/Input/Label primitives and copy the real EventFormDialog uses.
// It is a demonstration (nothing is saved), not a screen recording.
// Rendered at a fixed design size and scaled to fit its frame.

import { useEffect, useState } from "react";
import { CalendarDays, FolderPlus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const FRAMES = 6; // 0 list, 1 click, 2 form, 3 name typed, 4 dates, 5 created
const FRAME_MS = 1400;

/** Plays while `playing`; loops quietly, holding the last frame briefly. */
export function CreateEventWalkthrough({
  playing,
  kind = "create-event",
}: {
  playing: boolean;
  kind?: "create-event" | "create-tournament";
}) {
  const tournament = kind === "create-tournament";
  const name = tournament ? "Hyderabad Open 2026" : "Hyderabad Chess Festival 2026";
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(
      () => setFrame((f) => (f + 1) % FRAMES),
      frame === FRAMES - 1 ? FRAME_MS * 2 : FRAME_MS,
    );
    return () => window.clearTimeout(t);
  }, [frame, playing]);

  const formOpen = frame >= 2 && frame <= 4;

  return (
    <div
      role="img"
      aria-label={`Walkthrough: creating ${tournament ? "a tournament" : "an event"} from the Tournaments page`}
      data-frame={frame}
      className="pointer-events-none relative h-[300px] w-[420px] select-none overflow-hidden bg-background p-5"
    >
      <div aria-hidden="true">
        <div className="mb-4 flex items-center justify-between gap-2">
          <span className="text-sm font-medium tracking-wide">TOURNAMENTS</span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              tabIndex={-1}
              className={cn(
                "gap-1.5 transition-all motion-reduce:transition-none",
                frame === 1 &&
                  !tournament &&
                  "scale-95 ring-2 ring-primary ring-offset-2 ring-offset-background",
              )}
            >
              <FolderPlus className="size-3.5" />
              New event
            </Button>
            <Button
              size="sm"
              tabIndex={-1}
              className={cn(
                "gap-1.5",
                frame === 1 &&
                  tournament &&
                  "scale-95 ring-2 ring-primary ring-offset-2 ring-offset-background",
              )}
            >
              <Plus className="size-3.5" />
              New tournament
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          {frame >= 5 ? (
            <div className="rounded-xl border border-primary/50 bg-primary/5 p-3">
              <p className="text-sm font-medium">{name}</p>
              <p className="text-xs text-muted-foreground">
                {tournament ? "5 rounds · Dutch Swiss · Offline" : "Event · add tournaments next"}
              </p>
            </div>
          ) : null}
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-xl border border-border p-3">
              <div className="h-2.5 w-1/3 rounded bg-muted" />
              <div className="mt-2 h-2 w-1/5 rounded bg-muted" />
            </div>
          ))}
        </div>

        {formOpen ? (
          <div className="absolute inset-0 grid place-items-center bg-background/70 p-4">
            <div className="w-full max-w-sm space-y-2 rounded-2xl border border-border bg-card p-3">
              <p className="text-sm font-semibold">{tournament ? "New tournament" : "New event"}</p>
              <div className="space-y-1.5">
                <Label className="text-xs">
                  {tournament ? "Tournament name *" : "Event name *"}
                </Label>
                <Input
                  readOnly
                  tabIndex={-1}
                  value={frame >= 3 ? name : ""}
                  placeholder={
                    tournament ? "e.g. Summer Open 2025" : "e.g. Hyderabad Chess Festival 2026"
                  }
                  className={cn("h-8 text-xs", frame === 3 && "ring-2 ring-primary")}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">
                  {tournament ? "Tournament dates *" : "Event dates"}
                </Label>
                <div
                  className={cn(
                    "flex h-8 items-center gap-2 rounded-md border border-input px-2.5 text-xs",
                    frame === 4 ? "text-foreground ring-2 ring-primary" : "text-muted-foreground",
                  )}
                >
                  <CalendarDays className="size-3.5" />
                  {frame >= 4 ? "14 Nov – 16 Nov 2026" : "Select start and end date"}
                </div>
              </div>
              {tournament ? (
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <p className="mb-1 text-muted-foreground">Rounds *</p>
                    <p>5</p>
                  </div>
                  <div>
                    <p className="mb-1 text-muted-foreground">Pairing system *</p>
                    <p>Dutch Swiss</p>
                  </div>
                  <div>
                    <p className="mb-1 text-muted-foreground">Tournament type *</p>
                    <p>Offline</p>
                  </div>
                </div>
              ) : null}
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="secondary" size="sm" tabIndex={-1}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  tabIndex={-1}
                  className={cn(
                    frame === 4 && "ring-2 ring-primary ring-offset-2 ring-offset-card",
                  )}
                >
                  Create
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
