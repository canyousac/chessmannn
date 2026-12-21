// Display-only countdowns for online Arena play. Like LiveClock, the ticking
// lives here and only re-renders local presentation from an absolute Lichess
// timestamp; no request is ever issued on a timer.
import { useEffect, useState } from "react";

import { FIRST_MOVE_LABEL, firstMoveSecondsLeft, type LiveGameView } from "@/lib/online/board";
import { START_COUNTDOWN_LABELS, formatCountdown, startCountdownMs } from "@/lib/online/pairing";

/**
 * Pre-start countdown, derived only from Lichess' `startsAt` for a "created"
 * Arena. On reaching zero it disappears and asks the lobby to re-read once,
 * so the existing waiting/pairing state takes over.
 */
export function StartCountdown({
  phase,
  startsAt,
  onStart,
}: {
  phase: string;
  startsAt: string | null;
  onStart: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [mounted, setMounted] = useState(false);
  const remaining = startCountdownMs(phase, startsAt, now);
  const active = remaining !== null;
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  const [fired, setFired] = useState(false);
  useEffect(() => {
    if (mounted && !active && !fired && phase === "created" && startsAt) {
      setFired(true);
      onStart();
    }
  }, [mounted, active, fired, phase, startsAt, onStart]);
  if (!mounted || remaining === null || !startsAt) return null;
  const at = new Date(startsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return (
    <div
      className="border-board-accent/40 bg-board-accent/5 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3"
      role="timer"
      aria-live="off"
    >
      <div className="min-w-0">
        <span className="type-label text-muted-foreground block">
          {START_COUNTDOWN_LABELS.startsIn}
        </span>
        <span className="type-footnote text-muted-foreground block">
          {START_COUNTDOWN_LABELS.startsAt} {at}
        </span>
      </div>
      <span className="font-display text-3xl font-semibold tabular-nums">
        {formatCountdown(remaining)}
      </span>
    </div>
  );
}

/**
 * Lichess first-move deadline, shown above the board (never over it). Ticks
 * locally from the Lichess-derived deadline; hides itself the moment a move
 * exists, the game ends, or the deadline passes.
 */
export function FirstMoveCountdown({ view }: { view: LiveGameView | null }) {
  const [now, setNow] = useState(() => Date.now());
  const active = firstMoveSecondsLeft(view, Date.now()) !== null;
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [active]);
  const seconds = firstMoveSecondsLeft(view, now);
  if (seconds === null) return null;
  return (
    <div
      className="border-board-accent/60 bg-board-accent/10 flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
      role="timer"
      aria-live="polite"
    >
      <p className="font-display text-base font-semibold">{FIRST_MOVE_LABEL}</p>
      <p className="font-display text-2xl font-semibold tabular-nums">{seconds}</p>
    </div>
  );
}
