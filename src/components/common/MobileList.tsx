// Shared mobile presentation primitives.
//
// Presentation only: a grouped list of rows that share one surface and one
// hairline, instead of a bordered card per record. No data access, no actions
// of its own — callers pass the same content and the same controls they render
// on desktop.

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface MobileListProps {
  /** Optional group label, aligned with the row text. */
  label?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function MobileList({ label, className, children }: MobileListProps) {
  return (
    <div>
      {label ? <p className="mobile-group-label">{label}</p> : null}
      <div className={cn("mobile-group", className)}>{children}</div>
    </div>
  );
}

export interface MobileListRowProps {
  /** Leading slot: checkbox, avatar, board number. */
  leading?: ReactNode;
  /** Dominant line — the thing the operator scans for. */
  primary: ReactNode;
  /** Supporting metadata; visually recedes. */
  secondary?: ReactNode;
  /** Status or badges, under the metadata. */
  status?: ReactNode;
  /** Trailing slot: value, action or overflow menu. */
  trailing?: ReactNode;
  className?: string;
}

export function MobileListRow({
  leading,
  primary,
  secondary,
  status,
  trailing,
  className,
}: MobileListRowProps) {
  return (
    <div className={cn("mobile-row", className)}>
      {leading ? <div className="flex shrink-0 items-center pt-0.5">{leading}</div> : null}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="mobile-primary-text truncate">{primary}</div>
        {secondary ? <div className="mobile-meta-text truncate">{secondary}</div> : null}
        {status ? <div className="flex flex-wrap items-center gap-1.5 pt-0.5">{status}</div> : null}
      </div>
      {trailing ? (
        <div className="flex shrink-0 items-center gap-1 self-center">{trailing}</div>
      ) : null}
    </div>
  );
}
