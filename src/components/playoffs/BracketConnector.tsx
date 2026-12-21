import { cn } from "@/lib/utils";

/** Horizontal gap between a feeder card and the vertical bracket spine. */
export const CONNECTOR_STUB = 24;
/** Width of the arrow segment running into the next round's card. */
export const CONNECTOR_ARROW = 36;
/** Total horizontal distance between two round columns. */
export const CONNECTOR_WIDTH = CONNECTOR_STUB + CONNECTOR_ARROW;

interface FeederProps {
  /** Solid once the feeder match is decided (win or bye); dashed while pending. */
  decided: boolean;
  first: boolean;
  last: boolean;
  /** A lone feeder needs no vertical spine. */
  spine: boolean;
}

/**
 * Right-angle bracket lines leaving one feeder match: a horizontal stub at the
 * card's centre plus the shared vertical spine segment. Purely decorative —
 * progression is also stated in text for screen readers.
 */
export function BracketFeederLines({ decided, first, last, spine }: FeederProps) {
  return (
    <>
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-1/2 -translate-y-px border-t-2",
          decided ? "border-solid border-border" : "border-dashed border-muted-foreground/40",
        )}
        style={{ right: 0, width: CONNECTOR_STUB }}
      />
      {spine && (
        <span
          aria-hidden
          className="pointer-events-none absolute right-0 border-r-2 border-border"
          style={{ top: first ? "50%" : 0, bottom: last ? "50%" : 0 }}
        />
      )}
    </>
  );
}

/**
 * The arrow segment from the bracket spine into the next round's card.
 */
export function BracketArrow({ decided }: { decided: boolean }) {
  return (
    <div aria-hidden className="relative self-stretch" style={{ width: CONNECTOR_ARROW }}>
      <span
        className={cn(
          "absolute left-0 top-1/2 w-full -translate-y-px border-t-2",
          decided ? "border-solid border-border" : "border-dashed border-muted-foreground/40",
        )}
      />
      <span className="absolute right-0 top-1/2 h-0 w-0 -translate-y-1/2 border-y-[5px] border-l-[8px] border-y-transparent border-l-border" />
    </div>
  );
}

/** Downward progression indicator used by the stacked (mobile) layout. */
export function BracketDownArrow({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-1 type-caption-1 text-muted-foreground">
      <span aria-hidden className="h-4 border-l-2 border-border" />
      <span
        aria-hidden
        className="h-0 w-0 border-x-[5px] border-t-[8px] border-x-transparent border-t-border"
      />
      <span>{label}</span>
    </div>
  );
}
