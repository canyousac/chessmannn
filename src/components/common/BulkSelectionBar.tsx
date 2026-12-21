// Floating bulk-selection pill shared by player lists: sticks to the bottom of
// its container while a selection exists, matching the event players panel.
// Extra actions render between the count and the Clear button.
//
// On phones the bar is fixed above the bottom nav. It is portaled to <body>
// because an animated (transformed) ancestor would otherwise become the
// containing block for `position: fixed` and push the bar off-screen.

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";

interface Props {
  count: number;
  onClear: () => void;
  children?: ReactNode;
}

export function BulkSelectionBar({ count, onClear, children }: Props) {
  const isMobile = useIsMobile();
  const bar = (
    <div
      role="region"
      aria-label="Bulk actions"
      className="ep-bulk z-[45] flex items-center gap-2.5 p-2.5 pl-5"
    >
      <span className="mr-1 whitespace-nowrap font-semibold tabular-nums">{count} selected</span>
      {children}
      <Button
        variant="ghost"
        type="button"
        className="ep-bulk-control h-11 rounded-full px-4 font-medium"
        onClick={onClear}
      >
        <X className="size-4" aria-hidden />
        Clear
      </Button>
    </div>
  );
  if (isMobile && typeof document !== "undefined") {
    return createPortal(<div className="event-players-reference">{bar}</div>, document.body);
  }
  return bar;
}
