// "About the event" — the organizer's existing description (plus an optional
// long description), rendered with paragraph/line-break support and an
// accessible expand control that reads inline at the end of the clamped text.

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { EventMarkdown } from "@/lib/markdown/eventMarkdown";

const APPROX_CHARS_PER_LINE = 60;

function estimateClampable(text: string) {
  // Fallback estimate when true layout measurement isn't available (e.g. tests).
  return text.length > APPROX_CHARS_PER_LINE * 3;
}

export function EventDescription({
  description,
  longDescription,
  intro,
}: {
  description?: string | null;
  /** Optional extended text appended below the short description. */
  longDescription?: string | null;
  /** e.g. "Join Blitz Open by Vishal Chess Academy." */
  intro?: string | null;
}) {
  const short = description?.trim() ?? "";
  const long = longDescription?.trim() ?? "";
  const introLine = intro?.trim() ?? "";
  // Same rule as the landing adapter: the saved description wins; the long
  // description is only a fallback, so the two are never concatenated.
  const text = short || long;
  const hasText = Boolean(text);

  const [expanded, setExpanded] = useState(false);
  // Start clamped so long content never flashes fully-expanded before measurement.
  const [clampable, setClampable] = useState(true);
  const [measured, setMeasured] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      // No layout engine available; fall back to a character estimate.
      setClampable(estimateClampable(text));
      setMeasured(true);
      return;
    }

    const measure = () => {
      if (!contentRef.current || expanded) return;
      const { scrollHeight, clientHeight } = contentRef.current;
      setClampable(scrollHeight > clientHeight + 1);
      setMeasured(true);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  if (!text && !introLine) return null;

  const clamped = clampable && !expanded;

  return (
    <section aria-labelledby="about-event" className="space-y-1.5">
      <h2 id="about-event" className="text-text-primary text-[15px] font-medium sm:text-base">
        About the event
      </h2>
      {introLine ? <p className="text-text-secondary text-[13px] leading-5">{introLine}</p> : null}
      {hasText ? (
        <div className="relative">
          <div
            ref={contentRef}
            tabIndex={expanded ? 0 : undefined}
            className={cn(
              "text-text-secondary space-y-2 text-[13px] leading-5",
              clamped
                ? "max-h-[5rem] overflow-hidden"
                : "max-h-64 overflow-y-auto [scrollbar-gutter:stable]",
            )}
          >
            <EventMarkdown source={text} />
          </div>
          {clampable && measured ? (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
              className={cn(
                "text-text-accent focus-visible:ring-ring rounded text-[13px] font-medium focus-visible:ring-2 focus-visible:outline-none",
                clamped
                  ? "from-background via-background absolute right-0 bottom-0 bg-gradient-to-l via-45% to-transparent pl-10"
                  : "mt-1",
              )}
            >
              {expanded ? "Read less" : "Read more"}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
