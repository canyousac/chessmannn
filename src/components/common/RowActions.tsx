// Shared row action menu: collapses per-row actions behind a trigger.
//
// Defaults to a vertical-ellipsis (⋮) trigger. Pass `trigger="share"` to render
// a Share icon instead — used by the event and registration-center headers,
// where every item in the menu is a registration-link / share action.

import { MoreVertical, Share2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Distance (px) a touch may drift and still count as a tap; beyond this the
// gesture was a scroll and the menu must not open.
const TAP_SLOP_PX = 10;

interface RowActionsProps {
  children: ReactNode;
  label?: string;
  /** Trigger glyph: "ellipsis" (default) or "share". */
  trigger?: "ellipsis" | "share";
}

export function RowActions({
  children,
  label = "Row actions",
  trigger = "ellipsis",
}: RowActionsProps) {
  const Icon: LucideIcon = trigger === "share" ? Share2 : MoreVertical;

  // Radix opens the menu on `pointerdown`, so a scroll that merely *starts* on
  // the trigger pops the menu open. For touch we suppress that and open only
  // on a tap that did not drift — mouse/keyboard behavior is unchanged.
  //
  // The touch guards must live on DropdownMenuTrigger, not on the Button:
  // Radix's Slot re-invokes the trigger's own pointerdown handler even when
  // the child already called preventDefault, so a Button-level guard would
  // not stop the toggle.
  const [open, setOpen] = useState(false);
  const touchOrigin = useRef<{ x: number; y: number } | null>(null);
  const touchScrolled = useRef(false);
  const touchWasOpen = useRef(false);
  const lastPointer = useRef("");

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        asChild
        onPointerDown={(event) => {
          if (event.pointerType === "touch") {
            touchOrigin.current = { x: event.clientX, y: event.clientY };
            touchScrolled.current = false;
            touchWasOpen.current = open;
            // Stop Radix from toggling open the moment the finger lands.
            event.preventDefault();
          } else {
            lastPointer.current = event.pointerType;
          }
        }}
        onPointerMove={(event) => {
          if (event.pointerType !== "touch" || !touchOrigin.current) return;
          const dx = event.clientX - touchOrigin.current.x;
          const dy = event.clientY - touchOrigin.current.y;
          if (dx * dx + dy * dy > TAP_SLOP_PX * TAP_SLOP_PX) {
            touchScrolled.current = true;
          }
        }}
        onPointerUp={(event) => {
          if (event.pointerType !== "touch") return;
          lastPointer.current = "touch";
          touchOrigin.current = null;
        }}
        onPointerCancel={() => {
          // The gesture was claimed by scrolling; a stray click may still
          // follow, so treat any upcoming tap as a scroll.
          if (touchOrigin.current) touchScrolled.current = true;
          touchOrigin.current = null;
        }}
        onClick={(event) => {
          if (lastPointer.current !== "touch") {
            return; // mouse: Radix already toggled on pointerdown
          }
          event.preventDefault();
          event.stopPropagation();
          lastPointer.current = "";
          if (touchScrolled.current) {
            touchScrolled.current = false;
            return;
          }
          // The outside-pointerdown dismissal closes an open menu, so a tap
          // on the open trigger must close, not toggle back open.
          setOpen(touchWasOpen.current ? false : true);
        }}
      >
        {/* Touch-target floor on small screens (44px); desktop keeps 36px so
            dense tables do not gain visual weight. */}
        <Button
          variant="ghost"
          size="icon"
          className="press size-11 rounded-md sm:size-9"
          aria-label={label}
        >
          <Icon className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
