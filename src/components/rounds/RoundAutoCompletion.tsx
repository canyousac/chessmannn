import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { formatCountdown, remainingMs } from "@/services/round/auto-completion";

/** Ticks once a second against a server-corrected clock. */
export function useCountdown(deadline: string | null, clockOffsetMs: number): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [deadline, clockOffsetMs]);
  if (!deadline) return null;
  return remainingMs(deadline, now + clockOffsetMs);
}

export function AutoCompleteIndicator({ remaining }: { remaining: number }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-2 px-2 py-0.5 font-mono type-caption-1 tabular-nums text-text-secondary">
      <Timer className="size-3" aria-hidden />
      <span aria-hidden>Auto-completes in {formatCountdown(remaining)}</span>
      <span className="sr-only">
        Round will auto-complete in about {Math.ceil(remaining / 60000)} minutes
      </span>
    </span>
  );
}
