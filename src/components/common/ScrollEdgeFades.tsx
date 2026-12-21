import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ScrollEdges } from "@/hooks/useScrollEdges";

export interface ScrollEdgeFadesProps {
  edges: ScrollEdges;
  /** Show a small chevron cue inside the right fade. */
  showCue?: boolean;
  className?: string;
  leftClassName?: string;
  rightClassName?: string;
}

/**
 * Scroll-position cues for a horizontally scrolling strip. Render inside a
 * `relative` wrapper that contains ONLY the scroller, so the gradient never
 * bleeds onto page or table content.
 */
export function ScrollEdgeFades({
  edges,
  showCue = true,
  className,
  leftClassName,
  rightClassName,
}: ScrollEdgeFadesProps) {
  return (
    <>
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-background via-background/80 to-transparent transition-opacity duration-200",
          edges.left ? "opacity-100" : "opacity-0",
          className,
          leftClassName,
        )}
      />
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 right-0 flex w-12 items-start justify-end bg-gradient-to-l from-background via-background/80 to-transparent transition-opacity duration-200",
          edges.right ? "opacity-100" : "opacity-0",
          className,
          rightClassName,
        )}
      >
        {showCue ? <ChevronRight className="mt-0.5 size-3.5 text-muted-foreground" /> : null}
      </div>
    </>
  );
}
