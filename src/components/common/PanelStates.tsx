// Shared loading / error / empty presentation for the Tournament Dashboard.
//
// Presentation only: no data access, no business logic. These exist so every
// dashboard tab reserves the same space while loading and reports failures with
// one consistent inline treatment instead of a bare sentence that shifts the
// layout when content arrives.

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

import { cn } from "@/lib/utils";

/** A single skeleton bar. Opacity pulse only — never a travelling shimmer. */
function SkeletonBar({ className }: { className?: string }) {
  return <div className={cn("skeleton-pulse h-3 rounded bg-muted", className)} />;
}

export interface PanelSkeletonProps {
  /** Number of body rows to reserve. */
  rows?: number;
  /** Number of columns in the reserved header row. */
  columns?: number;
  /** Optional label announced to assistive technology. */
  label?: string;
  className?: string;
}

/**
 * Table-shaped skeleton: a header strip plus body rows inside the same hairline
 * frame the real table uses, so nothing jumps when data resolves.
 */
export function PanelTableSkeleton({
  rows = 6,
  columns = 5,
  label = "Loading",
  className,
}: PanelSkeletonProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={cn("overflow-hidden rounded-lg border border-hairline", className)}
    >
      <div
        className="grid gap-3 border-b border-hairline bg-surface-2 px-2.5 py-2.5"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: columns }, (_, i) => (
          <SkeletonBar key={i} className="h-2.5 w-[70%]" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          className="grid gap-3 border-t border-hairline px-2.5 py-3 first:border-t-0"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }, (_, c) => (
            <SkeletonBar key={c} className={c === 0 ? "w-1/2" : "w-[85%]"} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Header + table skeleton for a whole tab body. */
export function PanelSkeleton({ rows, columns, label, className }: PanelSkeletonProps) {
  return (
    <div className={cn("space-y-4", className)}>
      <div className="space-y-2">
        <SkeletonBar className="h-3.5 w-40" />
        <SkeletonBar className="h-2.5 w-64" />
      </div>
      <PanelTableSkeleton
        {...(rows ? { rows } : {})}
        {...(columns ? { columns } : {})}
        {...(label ? { label } : {})}
      />
    </div>
  );
}

export interface PanelErrorProps {
  /** Exact message text preserved from the caller. */
  message: string;
  /** Optional recovery affordance that already exists on the surface. */
  action?: ReactNode;
  className?: string;
}

/** One inline error treatment for every dashboard tab. */
export function PanelError({ message, action, className }: PanelErrorProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3",
        className,
      )}
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
      <p className="min-w-0 flex-1 type-footnote leading-relaxed text-destructive">{message}</p>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

export interface PanelEmptyProps {
  title: string;
  description?: string;
  /** Only actions that already exist on the surface. */
  action?: ReactNode;
  className?: string;
}

/** Consistent centred empty block inside the hairline frame. */
export function PanelEmpty({ title, description, action, className }: PanelEmptyProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-1.5 rounded-lg border border-hairline bg-surface-1 px-6 py-10 text-center",
        className,
      )}
    >
      <p className="type-footnote font-medium text-foreground">{title}</p>
      {description ? (
        <p className="max-w-md type-footnote leading-relaxed text-text-secondary">{description}</p>
      ) : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}

/**
 * Demoted informational note: a hairline aside that stays legible without
 * competing with the data it sits above.
 */
export function PanelNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        "rounded-md border border-hairline bg-surface-2 px-2.5 py-2 type-caption-1 leading-relaxed text-text-secondary",
        className,
      )}
    >
      {children}
    </p>
  );
}
