// Apple-style mobile bottom sheets (small screens only).
//
// Pure presentation: every item invokes a callback owned by the calling screen,
// which keeps using the existing production dialogs, mutations and routes.

import type * as React from "react";

import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";

export interface MobileActionSheetItem {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

/**
 * iOS action sheet: a grouped list of choices plus a separate Cancel button.
 * Used for the "⋮" club actions.
 */
export function MobileActionSheet({
  open,
  onOpenChange,
  title,
  items,
  cancelLabel = "Cancel",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  items: readonly MobileActionSheetItem[];
  cancelLabel?: string;
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[85dvh] gap-0 bg-surface-1 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <DrawerTitle className="sr-only">{title}</DrawerTitle>
        <div className="mt-3 overflow-hidden rounded-2xl bg-surface-0">
          {items.map((item, index) => (
            <button
              key={item.label}
              type="button"
              disabled={item.disabled}
              onClick={() => {
                onOpenChange(false);
                item.onSelect();
              }}
              className={cn(
                "flex min-h-14 w-full items-center justify-center px-5 text-center text-[0.9375rem] font-semibold transition-colors active:bg-accent disabled:opacity-50",
                index > 0 && "border-t border-hairline",
                item.destructive ? "text-destructive" : "text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="mt-2 min-h-14 w-full rounded-2xl bg-control text-[0.9375rem] font-bold text-foreground transition-colors active:bg-accent"
        >
          {cancelLabel}
        </button>
      </DrawerContent>
    </Drawer>
  );
}

export interface MobileOptionSheetItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

/**
 * iOS option sheet: a titled list of icon rows with a trailing "Done" link.
 * Used for the club "Add players" split-button dropdown.
 */
export function MobileOptionSheet({
  open,
  onOpenChange,
  title,
  items,
  doneLabel = "Done",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  items: readonly MobileOptionSheetItem[];
  doneLabel?: string;
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[85dvh] gap-0 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 pt-3 pb-3">
          <DrawerTitle className="min-w-0 truncate text-left text-[1rem] font-bold">
            {title}
          </DrawerTitle>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="shrink-0 px-1 text-[0.9375rem] font-semibold text-primary"
          >
            {doneLabel}
          </button>
        </div>
        <div>
          {items.map((item, index) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                onOpenChange(false);
                item.onSelect();
              }}
              className={cn(
                "flex min-h-14 w-full items-center gap-3 px-5 text-left text-[0.9375rem] font-semibold transition-colors active:bg-accent",
                index > 0 && "border-t border-hairline",
              )}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-[0.5625rem] bg-primary/10 text-primary">
                <item.icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </button>
          ))}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
