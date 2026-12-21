// Online Tournaments, Phase 6 — the move list.
//
// Memoised on the move string alone, so a clock tick never rebuilds it. Moves
// are shown in algebraic notation, derived locally from the authoritative UCI
// list the Board API stream delivers.

import { memo, useEffect, useMemo, useRef } from "react";
import { Chess, type Square } from "chess.js";

import { cn } from "@/lib/utils";

function toSan(moves: string): string[] {
  const chess = new Chess();
  const out: string[] = [];
  for (const uci of moves.trim() ? moves.trim().split(/\s+/) : []) {
    try {
      const played = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        ...(uci.length > 4 ? { promotion: uci[4] } : {}),
      });
      out.push(played.san);
    } catch {
      out.push(uci);
      break;
    }
  }
  return out;
}

export const MoveList = memo(function MoveList({
  moves,
  className,
}: {
  moves: string;
  className?: string;
}) {
  const san = useMemo(() => toSan(moves), [moves]);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [san.length]);

  if (san.length === 0) {
    return <p className={cn("type-footnote text-muted-foreground", className)}>No moves yet.</p>;
  }

  const pairs: Array<[string, string | null]> = [];
  for (let i = 0; i < san.length; i += 2) pairs.push([san[i]!, san[i + 1] ?? null]);

  return (
    <ol className={cn("type-footnote grid gap-x-3 gap-y-1", className)} aria-label="Moves">
      {pairs.map(([white, black], index) => (
        <li key={index} className="flex items-baseline gap-2 tabular-nums">
          <span className="text-muted-foreground w-6 shrink-0 text-right">{index + 1}.</span>
          <span className="w-16 shrink-0 font-medium">{white}</span>
          <span className="w-16 shrink-0 font-medium">{black ?? ""}</span>
        </li>
      ))}
      <div ref={endRef} />
    </ol>
  );
});
