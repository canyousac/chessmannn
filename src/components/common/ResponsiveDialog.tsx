// Shared presentation primitive: a centered dialog from `sm` up, a bottom
// sheet below it.
//
// Presentation only. It renders the exact same children in both modes, so
// fields, validation, actions and mutations are untouched — only the surface
// changes. Focus trapping and focus restoration come from the underlying
// primitives (Radix Dialog / Vaul Drawer), which both implement them.

import { useEffect, useState, type ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { cn } from "@/lib/utils";

const SHEET_QUERY = "(max-width: 639px)";

/** True below the `sm` breakpoint. SSR-safe: starts as `false`. */
export function useIsBottomSheet(): boolean {
  const [isSheet, setIsSheet] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(SHEET_QUERY);
    const sync = () => setIsSheet(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    return () => mql.removeEventListener("change", sync);
  }, []);

  return isSheet;
}

export interface ResponsiveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** Optional accessible description rendered under the title. */
  description?: ReactNode;
  /** Classes for the centered dialog surface (`sm` and up). */
  className?: string;
  /** Classes for the desktop header only; mobile stays unchanged. */
  headerClassName?: string;
  /** Classes for the bottom-sheet surface (below `sm`). */
  sheetClassName?: string;
  /** Optional pinned footer. When present, only the middle content region scrolls. */
  footer?: ReactNode;
  /** Keep true for ordinary dialogs; destructive confirmations can rely on Cancel. */
  showCloseButton?: boolean;
  children: ReactNode;
}

export function ResponsiveDialog({
  open,
  onOpenChange,
  title,
  description,
  className,
  headerClassName,
  sheetClassName,
  footer,
  showCloseButton = true,
  children,
}: ResponsiveDialogProps) {
  const isSheet = useIsBottomSheet();

  if (isSheet) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className={cn("max-h-[90dvh] overflow-hidden", sheetClassName)}>
          <DrawerHeader className="gap-1 px-5 pt-3 pb-3 text-left">
            <DrawerTitle className="flex items-center gap-2 text-[1.0625rem] leading-6">
              {title}
            </DrawerTitle>
            {description && !footer ? (
              <DrawerDescription className="type-footnote leading-[1.15rem]">
                {description}
              </DrawerDescription>
            ) : null}
          </DrawerHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            {description && footer ? (
              <DrawerDescription className="type-footnote leading-[1.15rem]">
                {description}
              </DrawerDescription>
            ) : null}
            {children}
          </div>
          {footer ? (
            <div className="shrink-0 border-t border-separator px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              {footer}
            </div>
          ) : null}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={className} showCloseButton={showCloseButton}>
        <DialogHeader className={headerClassName}>
          <DialogTitle className="flex items-center gap-2 type-callout">{title}</DialogTitle>
          {description && !footer ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {footer ? (
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
            {description ? <DialogDescription>{description}</DialogDescription> : null}
            {children}
          </div>
        ) : (
          children
        )}
        {footer ? <div className="shrink-0 border-t border-separator pt-4">{footer}</div> : null}
      </DialogContent>
    </Dialog>
  );
}
