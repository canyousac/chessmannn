// Online Tournaments, Phase 6 — the clock display.
//
// Lichess remains the ONLY authority for time. This component invents nothing:
// it counts down locally from the last figure the stream delivered, and every
// authoritative update resets it (see `projectedClock`). Isolating the ticking
// here is also a performance decision — the clock repaints several times a
// second without re-rendering the board, the move list or the page.

import { memo, useEffect, useState } from "react";

import { cn } from "@/lib/utils";
import {
  CLOCK_TICK_MS,
  projectedClock,
  type GameSide,
  type LiveGameView,
} from "@/lib/online/board";

/** mm:ss, and m:ss.s under ten seconds so a scramble stays readable. */
export function formatClock(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  const safe = Math.max(0, ms);
  const total = Math.floor(safe / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (safe < 10_000)
    return `${minutes}:${String(seconds).padStart(2, "0")}.${Math.floor((safe % 1000) / 100)}`;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export const LiveClock = memo(function LiveClock({
  view,
  side,
  className,
}: {
  view: LiveGameView | null;
  side: GameSide;
  className?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  const running = Boolean(view && !view.finished && view.clock);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, [running]);

  const projected = projectedClock(view, now);
  const ms = side === "white" ? projected.whiteMs : projected.blackMs;
  const active = Boolean(view && !view.finished && view.turn === side);
  const low = ms !== null && ms < 20_000;

  return (
    <span
      className={cn(
        "font-display tabular-nums transition-colors",
        active ? "text-foreground" : "text-muted-foreground",
        low && active && "text-destructive",
        className,
      )}
      aria-label={`${side} clock`}
      aria-live={active ? "polite" : "off"}
    >
      {formatClock(ms)}
      {low && active ? <span className="sr-only">, low time</span> : null}
    </span>
  );
});
